import { PrismaClient } from '@prisma/client'
import { readFile } from 'node:fs/promises'
import raw from '../shared/order.json' with { type: 'json' }
import { fixture, calculate } from '../shared/domain.ts'

const db = new PrismaClient()
const order = fixture(raw)
const view = calculate(order, 'matching')
if (
  view.total !== raw.totalKopecks ||
  view.counts.matched !== raw.processedCount ||
  view.counts.all !== raw.totalCount
)
  throw new Error('Контрольные значения учебной заявки не совпадают')
const pdf = await readFile(new URL('../shared/invoice-demo.pdf', import.meta.url))
// Повторный запуск контейнера сохраняет ранее выданные сессии и вопросы.
try {
  await db.order.upsert({
    where: { number: order.number },
    update: {},
    create: {
      number: order.number,
      privateNote: 'Внутренний расчёт',
      buyer: { connectOrCreate: { where: { id: 'demo' }, create: { id: 'demo', ...order.payer } } },
      invoice: { create: { ...order.invoice, paymentStatus: order.paymentStatus, pdf } },
      lines: { create: order.items },
    },
  })
  console.log('Учебная заявка готова')
} finally {
  await db.$disconnect()
}
