import type { Item } from '../shared/domain'

export type Filter = 'all' | Item['status']
type Term = { key: string; start: number; end: number }
const normalize = (text: string) => text.toLowerCase().replaceAll('ё', 'е')

// Числовые атрибуты сравниваем целиком. 3,2 мм не должны совпасть с запросом «2 м».
// Индексы остаются в исходной строке для подсветки без вставки HTML.
function tokens(text: string): Term[] {
  const terms: Term[] = []
  const source = normalize(text)
  const re =
    /(?:#|№)\s*\d+|(?:dn|ду|дн|ø|⌀)\s*\d+(?:\s*\/\s*\d+)?|demo\s*[-–]?\s*\d+|sn\s*\d+|\d+(?:[.,]\d+)?(?:\s*(?:мм|mm|м|m)(?!\p{L})|\s*°)?|\p{L}+/gu
  for (const m of source.matchAll(re)) {
    const key = m[0]
      .replace(/\s|[-–]/g, '')
      .replace(/^№/, '#')
      .replace(/^(ду|дн|ø|⌀)/, 'dn')
      .replace(',', '.')
      .replace(/(\d)m(m?)$/, (_, n, extra) => n + (extra ? 'мм' : 'м'))
    terms.push({ key, start: m.index, end: m.index + m[0].length })
  }
  return terms
}
function match(value: string, term: string) {
  if (value === term) return true
  if (/^dn\d+$/.test(term)) return value.startsWith(term + '/')
  if (/^\d+(?:\.\d+)?$/.test(term)) {
    return value
      .replace(/^dn/, '')
      .replace(/(мм|м|°)$/, '')
      .split('/')
      .includes(term)
  }
  if (/^\d+(?:\.\d+)?м{1,2}$/.test(term) && /^\d+(?:\.\d+)?м{1,2}$/.test(value)) {
    const mm = (s: string) => parseFloat(s) * (s.endsWith('мм') ? 1 : 1000)
    return mm(value) === mm(term)
  }
  return /^\p{L}+$/u.test(term) && value.includes(term)
}
export function searchTerms(query: string) {
  const terms = tokens(query).map((t) => t.key)
  return terms.length || !query.trim() ? terms : ['?']
}
export function highlights(source: string, terms: string[]) {
  if (!terms.length) return [{ value: source, hit: false }]
  const parts: { value: string; hit: boolean }[] = []
  let last = 0
  for (const t of tokens(source)) {
    if (!terms.some((term) => match(t.key, term))) continue
    if (t.start > last) parts.push({ value: source.slice(last, t.start), hit: false })
    parts.push({ value: source.slice(t.start, t.end), hit: true })
    last = t.end
  }
  if (last < source.length) parts.push({ value: source.slice(last), hit: false })
  return parts
}
export function filterItems(items: Item[], filter: Filter, query: string) {
  const terms = searchTerms(query)
  return items.filter((item) => {
    if (filter !== 'all' && item.status !== filter) return false
    if (!terms.length) return true
    const fields = [item.clientName, item.supplierName, item.supplierSku].flatMap((s) =>
      s ? tokens(s) : [],
    )
    return terms.every((q) =>
      q.startsWith('#') ? q === '#' + item.id : fields.some((t) => match(t.key, q)),
    )
  })
}
