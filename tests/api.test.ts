import { afterAll, beforeAll, expect, test } from 'vitest'
import { readFile } from 'node:fs/promises'
import { createApp } from '../backend/app.ts'
import { PrismaClient } from '@prisma/client'

const app = await createApp()
const db = new PrismaClient()
const sessions: string[] = []
let base: string
async function open() {
  const res = await app.inject('/api/session')
  expect(res.statusCode).toBe(200)
  const id = res.cookies[0].value
  expect(res.cookies[0].httpOnly).toBe(true)
  sessions.push(id)
  base = '/api/orders/' + res.json().number
  return { cabinet: id }
}
beforeAll(async () => {
  await app.ready()
})
afterAll(async () => {
  await db.session.deleteMany({ where: { id: { in: sessions } } })
  await db.$disconnect()
  await app.close()
})
const get = (cookies: Record<string, string>, url = base) => app.inject({ url, cookies })
const post = (cookies: Record<string, string>, path: string, payload: object) =>
  app.inject({ method: 'POST', url: base + '/' + path, cookies, payload })
test('Health и фактические маршруты в OpenAPI', async () => {
  expect((await app.inject('/api/health')).json()).toEqual({ ok: true })
  const spec = (await app.inject('/docs/json')).json()
  expect(spec.paths['/api/orders/{id}/approve'].post).toBeDefined()
})
test('Клиентский DTO, сессия и проверка прав на PDF', async () => {
  const c = await open()
  const r = await get(c)
  expect(r.json().total).toBe(13178600)
  expect(r.body).not.toMatch(/privateNote|procurementCost|buyerId|sessionId|pdf":/)
  expect((await get({}, base)).statusCode).toBe(404)
  expect((await get(c, '/api/orders/99999999/invoice')).statusCode).toBe(404)
  expect((await get({}, base + '/invoice')).statusCode).toBe(404)
  const pdf = await get(c, base + '/invoice')
  expect(pdf.rawPayload.equals(await readFile('shared/invoice-demo.pdf'))).toBe(true)
  await post(c, 'scenario', { revision: 0, stage: 'received' })
  expect((await get(c, base + '/invoice')).statusCode).toBe(404)
  expect((await get(c)).body).not.toContain('DEMO-001')
})
test('Изоляция двух посетителей, сохранение вопроса и валидация', async () => {
  const c = await open(),
    other = await open()
  const text = 'Когда будет доступен тройник?'
  expect((await post(c, 'questions', { revision: 0, lineId: 10, text: '  ' })).statusCode).toBe(400)
  expect((await post(c, 'questions', { revision: 0, lineId: 500, text })).statusCode).toBe(409)
  expect((await post(c, 'questions', { revision: 0, lineId: 10, text })).statusCode).toBe(200)
  expect((await get(c, base + '/events')).json()[0].text).toBe(text)
  expect((await get(other)).body).not.toContain(text)
  expect((await get(c)).json().revision).toBe(1)
})
test('Два одновременных подтверждения дают один переход и одну запись', async () => {
  const c = await open()
  expect((await post(c, 'approve', { revision: 0, choice: 'accept' })).statusCode).toBe(409)
  await post(c, 'scenario', { revision: 0, stage: 'review' })
  const attempt = () => post(c, 'approve', { revision: 1, choice: 'accept' })
  const responses = await Promise.all([attempt(), attempt()])
  expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409])
  const state = (await get(c)).json()
  expect(state.stage).toBe('confirmed')
  expect(state.payment).toBe('unpaid')
  expect(state.events.filter((e: { kind: string }) => e.kind === 'accept')).toHaveLength(1)
  expect((await post(c, 'scenario', { revision: 1, stage: 'received' })).statusCode).toBe(409)
  expect((await get(c)).json().revision).toBe(2)
})
test('Истёкшая сессия не даёт получить документ', async () => {
  const c = await open()
  await db.session.update({ where: { id: c.cabinet }, data: { expires: new Date(0) } })
  expect((await get(c, base + '/invoice')).statusCode).toBe(404)
})
test('Сервер отклоняет неверный состав закрытия и гонку двух вкладок', async () => {
  const c = await open()
  const finish = { revision: 1, excludeIds: [10] }
  expect((await post(c, 'complete', { ...finish, revision: 0 })).statusCode).toBe(409)
  expect((await post(c, 'scenario', { revision: 0, stage: 'shipped' })).statusCode).toBe(200)
  expect((await post(c, 'complete', { revision: 1 })).statusCode).toBe(400)
  expect((await post(c, 'complete', { ...finish, excludeIds: [] })).statusCode).toBe(409)
  expect((await post(c, 'complete', { ...finish, excludeIds: [5] })).statusCode).toBe(409)
  expect((await post({}, 'complete', finish)).statusCode).toBe(404)
  const r = await Promise.all([post(c, 'complete', finish), post(c, 'complete', finish)])
  expect(r.map((res) => res.statusCode).sort()).toEqual([200, 409])
  const state = (await get(c)).json()
  expect(state.stage).toBe('completed')
  expect(state.total).toBe(13178600)
  expect(state.items[9].status).toBe('excluded')
  expect(state.events.filter((e: { kind: string }) => e.kind === 'complete')).toHaveLength(1)
  expect(
    (await get(c, base + '/invoice')).rawPayload.equals(await readFile('shared/invoice-demo.pdf')),
  ).toBe(true)
})
test('Все восемь состояний доступны в одной сессии, история обновляется', async () => {
  const c = await open()
  const stages = [
    'received',
    'matching',
    'review',
    'waiting',
    'confirmed',
    'shipping',
    'shipped',
    'completed',
  ]
  for (const [revision, stage] of stages.entries()) {
    const response = await post(c, 'scenario', { revision, stage })
    expect(response.statusCode).toBe(200)
    expect(response.json().stage).toBe(stage)
    expect(response.json().revision).toBe(revision + 1)
    expect(response.json().events).toEqual((await get(c, base + '/events')).json())
  }
})
