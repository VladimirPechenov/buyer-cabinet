import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import swagger from '@fastify/swagger'
import swaggerUI from '@fastify/swagger-ui'
import files from '@fastify/static'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { PrismaClient } from '@prisma/client'
import {
  serializerCompiler,
  validatorCompiler,
  jsonSchemaTransform,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod'
import {
  Conflict,
  completion,
  decision,
  eventSchema,
  question,
  snapshot,
  switchDemo,
} from '../shared/domain.ts'
import { begin, load, NotFound, scope, ttl, update } from './store.ts'

// Один экземпляр Prisma на сервер. Тесты обращаются к тем же маршрутам через inject.
export async function createApp(serveUI = false) {
  const db = new PrismaClient()
  const app = Fastify({ bodyLimit: 8192, logger: serveUI }).withTypeProvider<ZodTypeProvider>()
  app.addHook('onClose', async () => db.$disconnect())
  await app.register(cookie)
  await app.register(rateLimit, { max: 240, timeWindow: '1 minute' })
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Снабпорт',
        version: '2.0.0',
        description:
          'Сначала GET /api/session. Cookie связывает учебный заказ с браузером. Для изменений передайте актуальную revision. Ошибки 400, 404, 409 и 429.',
      },
    },
    transform: jsonSchemaTransform,
  })
  await app.register(swaggerUI, { routePrefix: '/docs', uiConfig: { validatorUrl: 'none' } })
  if (serveUI)
    await app.register(files, {
      root: fileURLToPath(new URL('../dist', import.meta.url)),
      wildcard: false,
    })

  app.setErrorHandler((e, req, reply) => {
    if (e instanceof NotFound)
      return reply.code(404).send({ message: 'Нет доступа к заявке или документу. Обновите страницу.' })
    if (e instanceof Conflict) return reply.code(409).send({ message: e.message })
    const status = (e as { statusCode?: number }).statusCode ?? 500
    if (status >= 500) req.log.error({ err: e }, 'Ошибка сервера')
    reply.code(status).send({
      message:
        status >= 500
          ? 'Сервис временно недоступен'
          : status === 429
            ? 'Слишком много запросов. Повторите позже.'
            : 'Проверьте поля запроса',
    })
  })
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff')
    if (
      req.method === 'POST' &&
      (req.headers['sec-fetch-site'] === 'cross-site' ||
        req.headers['content-type']?.split(';')[0] !== 'application/json')
    )
      return reply.code(403).send({ message: 'Запрос отклонён' })
  })
  const params = z.object({ id: z.string().regex(/^\d{1,32}$/) })
  const response = { 200: snapshot }
  const base = '/api/orders/:id'
  app.get('/api/health', { schema: { summary: 'Проверка API и базы данных' } }, async () => {
    await db.$queryRaw`SELECT 1`
    return { ok: true }
  })
  app.get(
    '/api/session',
    {
      config: { rateLimit: { max: 40, timeWindow: '1 minute' } },
      schema: { summary: 'Открыть или восстановить учебную сессию' },
    },
    async (req, reply) => {
      const s = await begin(db, req.cookies.cabinet)
      reply.setCookie('cabinet', s.id, {
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.COOKIE_SECURE === 'true',
        path: '/api',
        maxAge: ttl,
      })
      return { number: s.orderNo }
    },
  )
  // Согласованный снимок заявки и событий при параллельных изменениях.
  const read = (id: string | undefined, no: string) =>
    db.$transaction((tx) => load(tx, id, no), { isolationLevel: 'RepeatableRead' })
  app.get(base, { schema: { params, response, summary: 'Заявка покупателя' } }, (req) =>
    read(req.cookies.cabinet, req.params.id),
  )
  app.get(
    base + '/events',
    {
      schema: {
        params,
        response: { 200: z.array(eventSchema) },
        summary: 'Хронология текущего сценария',
      },
    },
    async (req) => (await read(req.cookies.cabinet, req.params.id)).events,
  )
  app.get(
    base + '/invoice',
    { schema: { params, summary: 'Исходный PDF на момент выставления', produces: ['application/pdf'] } },
    async (req, reply) => {
      const s = await db.session.findFirst({
        where: { ...scope(req.cookies.cabinet, req.params.id), stage: { not: 'received' } },
        select: { order: { select: { invoice: { select: { pdf: true, filename: true } } } } },
      })
      const invoice = s?.order.invoice
      if (!invoice) throw new NotFound()
      return reply
        .type('application/pdf')
        .header(
          'Content-Disposition',
          "attachment; filename*=UTF-8''" + encodeURIComponent(invoice.filename),
        )
        .send(Buffer.from(invoice.pdf))
    },
  )
  app.post(
    base + '/approve',
    { schema: { params, body: decision, response, summary: 'Согласовать или дождаться всех товаров' } },
    (req) =>
      db.$transaction((tx) =>
        update(tx, req.cookies.cabinet, req.params.id, req.body.revision, {
          kind: 'approve',
          choice: req.body.choice,
        }),
      ),
  )
  app.post(
    base + '/questions',
    { schema: { params, body: question, response, summary: 'Сохранить вопрос по строке' } },
    (req) =>
      db.$transaction((tx) =>
        update(tx, req.cookies.cabinet, req.params.id, req.body.revision, {
          kind: 'questions',
          lineId: req.body.lineId,
          text: req.body.text,
        }),
      ),
  )
  app.post(
    base + '/complete',
    {
      schema: {
        params,
        body: completion,
        response,
        summary: 'Завершить заявку по отгруженным позициям',
      },
    },
    (req) =>
      db.$transaction((tx) =>
        update(tx, req.cookies.cabinet, req.params.id, req.body.revision, {
          kind: 'complete',
          excludeIds: req.body.excludeIds,
        }),
      ),
  )
  // Этот маршрут предназначен исключительно для учебного окружения.
  app.post(
    base + '/scenario',
    { schema: { params, body: switchDemo, response, summary: 'Начать новый демосценарий' } },
    (req) =>
      db.$transaction((tx) =>
        update(tx, req.cookies.cabinet, req.params.id, req.body.revision, {
          kind: 'scenario',
          stage: req.body.stage,
        }),
      ),
  )
  return app
}
