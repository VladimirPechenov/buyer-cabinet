import type { Prisma } from '@prisma/client'
import {
  apply,
  calculate,
  Conflict,
  fixture,
  scenario,
  snapshot,
  timeline,
  type Action,
  type Entry,
} from '../shared/domain.ts'

type DB = Prisma.TransactionClient
export class NotFound extends Error {}
// Не загружаем в кабинет закупочные цены, внутреннюю заметку и байты PDF.
const fields = {
  number: true,
  buyer: { select: { name: true, inn: true, kpp: true, address: true, email: true } },
  invoice: { select: { number: true, filename: true, paymentStatus: true } },
  lines: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      clientName: true,
      supplierName: true,
      supplierSku: true,
      quantity: true,
      unit: true,
      unitPriceKopecks: true,
      lineTotalKopecks: true,
      shippingEta: true,
      status: true,
    },
  },
} satisfies Prisma.OrderSelect
function project(row: Prisma.OrderGetPayload<{ select: typeof fields }>) {
  return fixture({
    number: row.number,
    payer: row.buyer,
    items: row.lines,
    invoice: row.invoice,
    paymentStatus: row.invoice?.paymentStatus,
  })
}
const record = (entry: Entry, run: number) => ({ ...entry, at: new Date(entry.at), run })
export const ttl = 24 * 60 * 60
export async function begin(db: DB, id?: string) {
  const now = new Date()
  const prior =
    id &&
    (await db.session.findFirst({
      where: { id, expires: { gt: now } },
      select: { id: true, orderNo: true },
    }))
  if (prior) return prior
  await db.session.deleteMany({ where: { expires: { lte: now } } })
  // Единственный публичный набор данных. Покупатель никогда не задаётся параметром запроса.
  const row = await db.order.findFirstOrThrow({
    where: { buyerId: 'demo' },
    orderBy: { number: 'asc' },
    select: fields,
  })
  return db.session.create({
    data: {
      buyerId: 'demo',
      orderNo: row.number,
      stage: 'matching',
      expires: new Date(now.getTime() + ttl * 1000),
      events: { create: timeline(project(row), 'matching').map((e) => record(e, 0)) },
    },
    select: { id: true, orderNo: true },
  })
}
export function scope(id: string | undefined, orderNo: string) {
  if (!id) throw new NotFound()
  return { id, orderNo, expires: { gt: new Date() } }
}
export async function load(db: DB, id: string | undefined, no: string) {
  const s = await db.session.findFirst({ where: scope(id, no), include: { order: { select: fields } } })
  if (!s) throw new NotFound()
  const events = await db.event.findMany({
    where: { sessionId: s.id, run: s.run },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    select: { at: true, kind: true, lineId: true, text: true },
  })
  return snapshot.parse({
    ...calculate(project(s.order), scenario.parse(s.stage)),
    revision: s.revision,
    events: events.map((e) => ({ ...e, at: e.at.toISOString() })),
  })
}

// Вся функция вызывается в транзакции. Только одна вкладка заменит текущую версию.
// Если запись события не удастся, смена статуса тоже откатится.
export async function update(
  db: DB,
  id: string | undefined,
  no: string,
  revision: number,
  action: Action,
) {
  const where = scope(id, no)
  const s = await db.session.findFirst({ where, include: { order: { select: fields } } })
  if (!s) throw new NotFound()
  const change = apply(project(s.order), scenario.parse(s.stage), action)
  const run = s.run + Number(action.kind === 'scenario')
  const result = await db.session.updateMany({
    where: { ...where, revision },
    data: { revision: { increment: 1 }, stage: change.stage, run },
  })
  if (!result.count) throw new Conflict('Заявка обновилась. Обновите страницу перед повтором.')
  await db.event.createMany({ data: change.events.map((e) => ({ ...record(e, run), sessionId: s.id })) })
  return load(db, id, no)
}
