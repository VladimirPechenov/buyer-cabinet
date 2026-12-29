import type { Item, View } from '../shared/domain'
import { accusative, qty } from '../shared/domain'

export const steps = ['Принята', 'Подбор', 'Согласование', 'Отгрузка', 'Завершение']
export const scenarios = {
  received: { name: 'Заявка принята', step: 0, badge: 'Принята', title: 'Получили вашу заявку' },
  matching: { name: 'Подбор товаров', step: 1, badge: 'В работе', title: 'Подбираем товары' },
  review: { name: 'Согласование', step: 2, badge: 'Нужен ответ', title: 'Проверьте предложение' },
  waiting: {
    name: 'Ожидание полного подбора',
    step: 1,
    badge: 'В подборе',
    title: 'Ждём полного подбора',
  },
  confirmed: {
    name: 'Ожидание оплаты',
    step: 2,
    badge: 'Согласовано',
    title: 'Предложение согласовано',
  },
  shipping: {
    name: 'Подготовка к отгрузке',
    step: 3,
    badge: 'На сборке',
    title: 'Готовим товары к отгрузке',
  },
  shipped: { name: 'Товары отгружены', step: 3, badge: 'Отгружено', title: 'Товары отгружены' },
  completed: { name: 'Заявка завершена', step: 4, badge: 'Завершена', title: 'Заявка завершена' },
}
export function message({ counts, stage }: View) {
  const n = counts.matched
  const ongoing = counts.pending ? ' Остальные товары продолжаем подбирать.' : ''
  switch (stage) {
    case 'shipped':
      return (
        'Отгружено ' +
        qty(n) +
        '. ' +
        (counts.pending
          ? 'Можно дождаться остальных товаров или завершить заявку без них.'
          : 'Проверьте состав отгрузки и завершите заявку.')
      )
    case 'completed':
      return (
        'Отгружено ' +
        qty(n) +
        '. ' +
        (counts.excluded ? 'Исключено по вашему решению — ' + qty(counts.excluded) + '. ' : '') +
        'Дополнительных действий не требуется.'
      )
    case 'received':
      return 'Проверяем список товаров. Затем подберём предложения поставщиков. От вас пока ничего не требуется.'
    case 'matching':
      return counts.pending
        ? 'Уточняем цены и сроки. Платить пока не нужно. Сообщим, когда предложение будет готово.'
        : 'Сверяем предложение перед согласованием.'
    case 'review':
      return counts.pending
        ? 'Можно согласовать ' + accusative(n) + ' сейчас или дождаться полного подбора.'
        : 'Проверьте состав и подтвердите предложение.'
    case 'waiting':
      return 'Вы решили дождаться всех товаров. Сообщим, когда будет готово полное предложение. Платить пока не нужно.'
    case 'confirmed':
      return (
        'Согласовано ' +
        qty(n) +
        '. Подготовим их к отгрузке после оплаты. В демо платить не нужно.' +
        ongoing
      )
    case 'shipping':
      return 'Оплачено ' + qty(n) + '. Сообщим о готовности к отгрузке.' + ongoing
  }
}
export const pendingText = (n: number) => 'Показать ' + accusative(n) + ' в подборе'
export { filterItems, type Filter } from './search'
// Одинаковые сроки объединяем для планирования. Это не число будущих отгрузок.
export function groupShipping(items: Item[]) {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    const label =
      item.status === 'excluded'
        ? 'Исключено покупателем'
        : item.status === 'pending'
          ? 'Ожидает подбора'
          : (item.shippingEta?.replace(' после оплаты', '').replace('-', '–') ?? 'Срок уточняется')
    const group = groups.get(label) ?? []
    group.push(item)
    groups.set(label, group)
  }
  return [...groups].map(([label, rows]) => ({
    label,
    rows,
    total: rows.every((i) => i.lineTotalKopecks !== null)
      ? rows.reduce((s, i) => s + i.lineTotalKopecks!, 0)
      : null,
  }))
}

// CSV с BOM и разделителем для русской локали Excel. Нейтрализуем формулы в тексте.
export function csv(rows: Item[]) {
  const cell = (v: string | number | null) => {
    const value = String(v ?? '')
    return '"' + (/^[\s]*[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
  }
  const price = (v: number | null) => (v === null ? '' : (v / 100).toFixed(2).replace('.', ','))
  const data = [
    [
      '№',
      'Ваша заявка',
      'Товар поставщика',
      'Артикул',
      'Количество',
      'Ед.',
      'Цена, руб.',
      'Сумма, руб.',
      'Отгрузка',
      'Статус',
    ],
    ...rows.map((i) => [
      i.id,
      i.clientName,
      i.supplierName,
      i.supplierSku,
      i.quantity,
      i.unit,
      price(i.unitPriceKopecks),
      price(i.lineTotalKopecks),
      i.shippingEta,
      i.status === 'matched'
        ? 'Подобрано'
        : i.status === 'excluded'
          ? 'Исключено покупателем'
          : 'Ожидает подбора',
    ]),
  ]
  return '\uFEFF' + data.map((row) => row.map(cell).join(';')).join('\r\n')
}
export function exportCsv(number: string, rows: Item[]) {
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }))
  anchor.download = 'order-' + number + '.csv'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}
export function when(at?: string) {
  return at
    ? new Date(at).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
}
