import { test, expect } from 'vitest'
import raw from '../shared/order.json'
import { apply, calculate, fixture, plural, scenario, timeline } from '../shared/domain'
import { filterItems, csv, groupShipping } from '../frontend/model'
const order = fixture(raw)
const v = calculate(order, 'matching')
test('Исходные суммы, строки и отсутствие нулевой цены', () => {
  expect(v.total).toBe(13178600)
  expect(v.counts).toEqual({ all: 10, matched: 9, pending: 1, excluded: 0 })
  expect(v.items[9].unitPriceKopecks).toBeNull()
  expect(() => fixture({ ...raw, items: [{ ...raw.items[0], quantity: 7 }] })).toThrow()
})
test('До подбора нет счёта или предложений. Исходные данные не изменяются', () => {
  const first = calculate(order, 'received')
  expect(first.total).toBeNull()
  expect(first.invoice).toBeNull()
  expect(first.items.every((i) => i.supplierName === null && i.shippingEta === null)).toBe(true)
  expect(order.items[0].unitPriceKopecks).toBe(203800)
})
test('Сроки, включая неизвестный', () => {
  expect(groupShipping(v.items).map((g) => [g.rows.length, g.total])).toEqual([
    [7, 6584400],
    [2, 6594200],
    [1, null],
  ])
})
test('Поиск и CSV учитывают текущий фильтр, без интерпретации формул', () => {
  expect(filterItems(v.items, 'all', 'ду110, 2 м')[0].id).toBe(2)
  expect(filterItems(v.items, 'all', ' sInIkOn ')[0].id).toBe(1)
  const subset = filterItems(v.items, 'matched', 'demo-009')
  expect(csv(subset)).not.toContain('DEMO-008')
  expect(csv([{ ...v.items[0], clientName: '=1+2' }])).toContain("'=1+2")
  expect(filterItems(v.items, 'pending', 'demo-009')).toHaveLength(0)
})
test('Статус оплаты отделён от решения', () => {
  for (const stage of scenario.options) {
    const result = calculate(order, stage)
    expect(result.items[9].lineTotalKopecks).toBeNull()
    expect(timeline(order, stage).some((e) => e.kind === 'paid')).toBe(
      ['shipping', 'shipped', 'completed'].includes(stage),
    )
  }
  expect(apply(order, 'review', { kind: 'approve', choice: 'wait' }).stage).toBe('waiting')
  expect(() => apply(order, 'confirmed', { kind: 'approve', choice: 'accept' })).toThrow()
})
test('Другие количества и склонения', () => {
  const sample = fixture({ ...raw, items: [raw.items[9], raw.items[2]] })
  expect(calculate(sample, 'matching').total).toBe(492000)
  expect([1, 4, 11, 21, 23].map((n) => plural(n))).toEqual([
    'позиция',
    'позиции',
    'позиций',
    'позиция',
    'позиции',
  ])
})
test('Поиск по номерам и параметрам в обоих названиях', () => {
  const ids = (query: string) => filterItems(v.items, 'all', query).map((i) => i.id)
  expect(ids('#10')).toEqual([10])
  expect(ids('№ 10')).toEqual([10])
  expect(ids('труба 110')).toEqual([1, 2])
  expect(ids('труба 3 м')).toEqual([1, 8])
  expect(ids('труба 2 м')).toEqual([2])
  expect(ids('3000 mm')).toEqual([1, 8])
  expect(ids('отвод 45')).toEqual([3])
  expect(ids('ТРОЙНИК 160')).toEqual([10])
  expect(ids('3.2')).toEqual([1])
  expect(ids('труба DN 110')).toEqual(ids('Ду110 труба'))
  expect(ids('труба 11')).toEqual([])
  expect(ids('№1 DEMO-002')).toEqual([])
  expect(ids('Sinikon труба #1')).toEqual([1])
  expect(filterItems(v.items, 'matched', '#10')).toHaveLength(0)
})
test('Закрытие только после отгрузки с точным подтверждением остатка', () => {
  const action = { kind: 'complete' as const, excludeIds: [10] }
  for (const stage of scenario.options.filter((s) => s !== 'shipped'))
    expect(() => apply(order, stage, action)).toThrow()
  for (const excludeIds of [[], [1], [1, 10], [10, 10]])
    expect(() => apply(order, 'shipped', { ...action, excludeIds })).toThrow()
  const next = apply(order, 'shipped', action)
  const closed = calculate(order, next.stage)
  expect(closed.counts).toEqual({ all: 10, pending: 0, matched: 9, excluded: 1 })
  expect(closed.total).toBe(v.total)
  expect(closed.payment).toBe('paid')
  expect(csv(closed.items)).toContain('Исключено покупателем')
  expect(v.items[9].status).toBe('pending')
})
test('Демонстрационные даты по двум группам, выходные и хронология', () => {
  const events = timeline(order, 'completed', Date.parse('2026-12-27T15:00:00Z'))
  const batches = events.filter((e) => e.kind === 'shipped')
  expect(batches.map((e) => e.at.slice(0, 10))).toEqual(['2026-12-25', '2026-12-21'])
  expect(events.find((e) => e.kind === 'paid')?.at.slice(0, 10)).toBe('2026-12-16')
  expect(events.map((e) => e.at)).toEqual(
    events
      .map((e) => e.at)
      .sort()
      .reverse(),
  )
  expect(events[0].kind).toBe('complete')
  expect(batches.every((e) => !e.text.split(' · ')[1].includes('10'))).toBe(true)
})
