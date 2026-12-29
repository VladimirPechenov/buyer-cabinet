import { z } from 'zod'

// Белый список полей кабинета. Zod отбрасывает внутреннюю информацию при чтении.
const money = z.int().nonnegative()
const line = z.object({
  id: z.int().positive(),
  clientName: z.string(),
  quantity: z.int().positive(),
  unit: z.string(),
  supplierName: z.string().nullable(),
  supplierSku: z.string().nullable(),
  unitPriceKopecks: money.nullable(),
  lineTotalKopecks: money.nullable(),
  shippingEta: z.string().nullable(),
  status: z.enum(['pending', 'matched']),
})
const source = z.object({
  number: z.string().regex(/^\d+$/),
  payer: z.object({
    name: z.string(),
    inn: z.string(),
    kpp: z.string(),
    email: z.string(),
    address: z.string(),
  }),
  invoice: z.object({ number: z.string(), filename: z.string() }),
  items: z.array(line).min(1),
  paymentStatus: z.enum(['unpaid', 'paid']),
})
export type Order = z.infer<typeof source>
const visibleLine = line.extend({ status: z.enum(['pending', 'matched', 'excluded']) })
export type Item = z.infer<typeof visibleLine>
export function fixture(data: unknown) {
  const o = source.parse(data)
  if (new Set(o.items.map((i) => i.id)).size !== o.items.length) throw Error('Повтор номера строки')
  for (const i of o.items) {
    if (
      i.status === 'matched' &&
      (!i.supplierName ||
        i.unitPriceKopecks === null ||
        i.lineTotalKopecks !== i.quantity * i.unitPriceKopecks)
    )
      throw Error('Ошибка суммы строки ' + i.id)
    if (i.status === 'pending' && (i.unitPriceKopecks !== null || i.lineTotalKopecks !== null))
      throw Error('Цена до подбора')
  }
  return o
}

export const scenario = z.enum([
  'received',
  'matching',
  'review',
  'waiting',
  'confirmed',
  'shipping',
  'shipped',
  'completed',
])
export type Scenario = z.infer<typeof scenario>
export const version = z.int().nonnegative()
export const question = z.strictObject({
  revision: version,
  lineId: z.int().positive(),
  text: z.string().trim().min(3).max(500),
})
export const decision = z.strictObject({ revision: version, choice: z.enum(['accept', 'wait']) })
export const completion = z.strictObject({ revision: version, excludeIds: z.array(z.int().positive()) })
export const switchDemo = z.strictObject({ revision: version, stage: scenario })
export type Action =
  | { kind: 'questions'; lineId: number; text: string }
  | { kind: 'approve'; choice: 'wait' | 'accept' }
  | { kind: 'complete'; excludeIds: number[] }
  | { kind: 'scenario'; stage: Scenario }

export const eventSchema = z.object({
  at: z.string(),
  kind: z.string(),
  text: z.string(),
  lineId: z.number().nullable(),
})
export type Entry = z.infer<typeof eventSchema>
export const snapshot = z.object({
  number: source.shape.number,
  payer: source.shape.payer,
  invoice: source.shape.invoice.nullable(),
  items: z.array(visibleLine),
  stage: scenario,
  revision: version,
  events: z.array(eventSchema),
  counts: z.object({ all: version, matched: version, pending: version, excluded: version }),
  payment: z.enum(['paid', 'unpaid', 'none']),
  total: money.nullable(),
})
export type View = z.infer<typeof snapshot>
export function plural(n: number, forms = ['позиция', 'позиции', 'позиций']) {
  const category = new Intl.PluralRules('ru').select(n)
  return forms[category === 'one' ? 0 : category === 'few' ? 1 : 2]
}
export const qty = (n: number) => n + ' ' + plural(n)
export const accusative = (n: number) => n + ' ' + plural(n, ['позицию', 'позиции', 'позиций'])
export const rubles = (kopecks: number) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(kopecks / 100) + '\u00a0₽'

// Для сценария «Принята» скрываем предложения даже в JSON-ответе.
export function calculate(order: Order, stage: Scenario) {
  const items: Item[] =
    stage === 'received'
      ? order.items.map((i) => ({
          ...i,
          status: 'pending' as const,
          supplierName: null,
          supplierSku: null,
          unitPriceKopecks: null,
          lineTotalKopecks: null,
          shippingEta: null,
        }))
      : stage === 'completed'
        ? order.items.map((i) => (i.status === 'pending' ? { ...i, status: 'excluded' as const } : i))
        : order.items
  const matched = items.filter((i) => i.status === 'matched')
  const total = matched.length ? matched.reduce((s, i) => s + i.lineTotalKopecks!, 0) : null
  return {
    number: order.number,
    payer: order.payer,
    invoice: total === null ? null : order.invoice,
    items,
    stage,
    total,
    counts: {
      all: items.length,
      matched: matched.length,
      pending: items.filter((i) => i.status === 'pending').length,
      excluded: items.filter((i) => i.status === 'excluded').length,
    },
    payment:
      total === null
        ? ('none' as const)
        : ['shipping', 'shipped', 'completed'].includes(stage)
          ? ('paid' as const)
          : order.paymentStatus,
  }
}

// Для учебных отгрузок считаем только понедельник–пятницу. Праздники не моделируем.
function workdaysBack(at: number, n: number) {
  const day = new Date(at)
  while (n > 0 || [0, 6].includes(day.getUTCDay())) {
    if (![0, 6].includes(day.getUTCDay())) n--
    day.setUTCDate(day.getUTCDate() - 1)
  }
  return day.getTime()
}
// Образец истории отсчитывается от момента запуска демонстрации. Реальные действия
// имеют собственные метки времени и сохраняются в рамках того же прогона.
export function timeline(order: Order, stage: Scenario, now = Date.now()): Entry[] {
  const { items, counts, total, payment } = calculate(order, stage)
  const events: Entry[] = []
  const dispatched = stage === 'shipped' || stage === 'completed'
  const shippedAt = workdaysBack(now - 3 * 60000, 0)
  const groups = new Map<number, number[]>()
  for (const item of items.filter((i) => i.status === 'matched')) {
    const range = item.shippingEta?.match(/^(?:[0-9]+[-–])?([0-9]{1,3}) /)
    const days = range ? Number(range[1]) : 0
    groups.set(days, [...(groups.get(days) ?? []), item.id])
  }
  const maxDays = Math.max(0, ...groups.keys())
  const origin = dispatched ? workdaysBack(shippedAt, maxDays) : now
  const add = (minutes: number, kind: string, text: string) =>
    events.push({ at: new Date(origin - minutes * 60000).toISOString(), kind, text, lineId: null })
  add(125, 'start', 'Заявка получена. В списке ' + qty(counts.all))
  if (stage === 'received') return events
  add(110, 'start-search', 'Начали подбор товаров')
  add(85, 'request', 'Запросили цены и сроки у поставщиков')
  if (total !== null) {
    add(45, 'match', 'Подобрано ' + qty(counts.matched))
    add(40, 'invoice', 'Выставлен счёт № ' + order.invoice.number + ' на ' + rubles(total))
  }
  if (stage !== 'matching') add(30, 'review', 'Предложение передано на согласование')
  if (stage === 'waiting') add(20, 'wait', 'Выбрано ожидание полного предложения')
  if (stage === 'confirmed' || payment === 'paid')
    add(20, 'accept', 'Согласовано ' + qty(counts.matched))
  if (payment === 'paid') add(10, 'paid', 'Получена учебная оплата')
  if (payment === 'paid') add(5, 'shipping', 'Начали подготовку к отгрузке')
  if (dispatched) {
    for (const [days, ids] of [...groups].sort(([a], [b]) => a - b)) {
      events.push({
        at: new Date(workdaysBack(shippedAt, maxDays - days)).toISOString(),
        kind: 'shipped',
        lineId: null,
        text: 'Отгружено по счёту № ' + order.invoice.number + ' · строки № ' + ids.join(', '),
      })
    }
  }
  if (stage === 'completed')
    events.push({
      at: new Date(now - 60000).toISOString(),
      kind: 'complete',
      text: closingText(items.filter((i) => i.status === 'excluded').map((i) => i.id)),
      lineId: null,
    })
  return events.reverse()
}

function closingText(ids: number[]) {
  return (
    'Заявка завершена по решению покупателя.' +
    (ids.length
      ? ' Подбор прекращён по строкам № ' + ids.join(', ') + '. Они не отгружены и не входят в счёт.'
      : '')
  )
}
export class Conflict extends Error {}
// Только переключатель демо создаёт новый прогон. Решения проверяем по текущему этапу.
export function apply(
  order: Order,
  stage: Scenario,
  action: Action,
): { stage: Scenario; events: Entry[] } {
  if (action.kind === 'scenario') return { stage: action.stage, events: timeline(order, action.stage) }
  const at = new Date().toISOString()
  if (action.kind === 'complete') {
    const pending = order.items.filter((i) => i.status === 'pending').map((i) => i.id)
    // Покупатель должен подтвердить именно оставшиеся строки, включая их полный состав.
    if (
      stage !== 'shipped' ||
      !order.items.some((i) => i.status === 'matched') ||
      pending.length !== action.excludeIds.length ||
      !pending.every((id) => action.excludeIds.includes(id))
    )
      throw new Conflict('Проверьте состав отгрузки и список исключаемых позиций')
    return {
      stage: 'completed',
      events: [{ at, kind: 'complete', text: closingText(pending), lineId: null }],
    }
  }
  if (action.kind === 'questions') {
    if (!order.items.some((i) => i.id === action.lineId)) throw new Conflict('Позиция не найдена')
    return { stage, events: [{ at, kind: 'question', text: action.text, lineId: action.lineId }] }
  }
  const { counts, total } = calculate(order, stage)
  if (stage !== 'review' || total === null) throw new Conflict('Согласование сейчас недоступно')
  if (action.choice === 'wait' && !counts.pending) throw new Conflict('Все товары уже подобраны')
  const accept = action.choice === 'accept'
  return {
    stage: accept ? 'confirmed' : 'waiting',
    events: [
      {
        at,
        kind: action.choice,
        lineId: null,
        text: accept
          ? 'Согласовано ' + qty(counts.matched) + ' на ' + rubles(total)
          : 'Выбрано ожидание полного предложения',
      },
    ],
  }
}
