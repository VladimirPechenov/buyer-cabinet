import { MessageCircleQuestion, FileDown } from 'lucide-react'
import { ArrowRight, Clock3, Search, SearchX, Truck, X } from 'lucide-react'
import { filterItems, exportCsv, type Filter } from './model'
import { accusative, rubles, type Item, type View } from '../shared/domain'

import { highlights, searchTerms } from './search'
function Found({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlights(text, terms).map(({ value, hit }, i) => (hit ? <mark key={i}>{value}</mark> : value))}
    </>
  )
}

function ProductRow({ item, ask, terms }: { terms: string[]; item: Item; ask: (i: Item) => void }) {
  const excluded = item.status === 'excluded'
  const pending = item.status !== 'matched'
  const eta = item.shippingEta?.replace(' после оплаты', '').replace('-', '–')
  return (
    <tr className={pending ? 'pending' : ''}>
      <td className="index">{terms.includes('#' + item.id) ? <mark>{item.id}</mark> : item.id}</td>
      <td className="request">
        <small>Ваша заявка</small>
        <Found text={item.clientName ?? ''} terms={terms} />
      </td>
      <td className="offer">
        <div className="pair">
          <ArrowRight size={17} className="arrow" />
          <div>
            {pending ? (
              <>
                <span className="waiting">
                  <Clock3 size={15} />
                  {excluded ? 'Исключено по вашему решению' : 'Ожидает подбора'}
                </span>
                <div className="secondary">
                  {excluded ? 'В счёт и отгрузку не входит' : 'Цена и срок уточняются'}
                </div>
              </>
            ) : (
              <>
                <small>Предложение поставщика</small>
                <Found text={item.supplierName ?? ''} terms={terms} />
                <div className="secondary">
                  <Found text={item.supplierSku ?? ''} terms={terms} />
                </div>
              </>
            )}
          </div>
        </div>
      </td>
      <td className="qty">
        <small>Кол-во</small>
        {item.quantity} {item.unit}
      </td>
      <td className="price">
        <small>Цена за ед.</small>
        {item.unitPriceKopecks === null ? '—' : rubles(item.unitPriceKopecks)}
      </td>
      <td className="amount">
        <small>Сумма</small>
        {item.lineTotalKopecks === null ? '—' : rubles(item.lineTotalKopecks)}
      </td>
      <td className="eta">
        {eta ? (
          <div>
            <Truck size={17} />
            <span>
              <small>Отгрузка через </small>
              {eta}
              <small> после оплаты</small>
            </span>
          </div>
        ) : (
          '—'
        )}
      </td>
      <td className="question-cell">
        <button
          className="ask"
          aria-label={'Задать вопрос по позиции № ' + item.id}
          title="Задать вопрос"
          onClick={() => ask(item)}
        >
          <MessageCircleQuestion size={18} />
          <span>Задать вопрос</span>
        </button>
      </td>
    </tr>
  )
}

// Фильтр и поиск ограничивают таблицу и CSV. Итог всегда берём из полной заявки.
export function Positions({
  view,
  ask,
  filter,
  setFilter,
  query,
  setQuery,
}: {
  view: View
  ask: (item: Item) => void
  filter: Filter
  setFilter: (filter: Filter) => void
  query: string
  setQuery: (q: string) => void
}) {
  const filters: Partial<Record<Filter, string>> = {
    all: 'Все',
    matched: 'Подобрано',
    ...(view.counts.excluded ? { excluded: 'Исключено' } : { pending: 'В подборе' }),
  }
  const terms = searchTerms(query)
  const shown = filterItems(view.items, filter, query)
  return (
    <section className="panel positions" aria-labelledby="products">
      <div className="tools">
        <h2 tabIndex={-1} id="products">
          Состав заявки
        </h2>
        <div className="filters" role="group" aria-label="Статус позиции">
          {(Object.keys(filters) as Filter[]).map((key) => (
            <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>
              {filters[key]} <span>{view.counts[key]}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="csv"
          disabled={!shown.length}
          onClick={() => exportCsv(view.number, shown)}
          title="Выгрузить видимые строки в CSV"
          aria-label="Выгрузить видимые строки в CSV"
        >
          <FileDown size={18} />
          CSV
        </button>
        <div className="search">
          <Search size={18} />
          <input
            aria-label="Поиск по товару, артикулу или номеру строки"
            placeholder="Поиск по позициям"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="icon-btn" onClick={() => setQuery('')} aria-label="Очистить поиск">
              <X size={16} />
            </button>
          )}
        </div>
      </div>
      <span role="status" className="sr">
        Показано позиций: {shown.length}
      </span>
      {shown.length ? (
        <table>
          <thead>
            <tr>
              <th className="index">№</th>
              <th className="request">Ваша заявка</th>
              <th className="offer">Предложение поставщика</th>
              <th className="qty">Кол-во</th>
              <th className="price">Цена за ед.</th>
              <th className="amount">Сумма</th>
              <th className="eta">Отгрузка после оплаты</th>
              <th className="question-cell">
                <span className="sr">Вопрос</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => (
              <ProductRow item={item} terms={terms} ask={ask} key={item.id} />
            ))}
          </tbody>
        </table>
      ) : (
        <div className="no-results">
          <SearchX size={26} />
          <h3>Позиции не найдены</h3>
          <button
            className="link"
            onClick={() => {
              setFilter('all')
              setQuery('')
            }}
          >
            Сбросить поиск и фильтр
          </button>
        </div>
      )}
      {view.total !== null && (
        <div className="summary">
          <div>
            Итого по счёту за {accusative(view.counts.matched)}
            <p>
              {filter !== 'all' || query
                ? 'Показано ' +
                  shown.length +
                  ' из ' +
                  view.counts.all +
                  '. Фильтр не меняет сумму счёта.'
                : view.counts.pending
                  ? 'Товары в подборе не включены.'
                  : view.counts.excluded
                    ? 'Исключённые товары не входят в счёт.'
                    : 'Все товары включены.'}
            </p>
          </div>
          <strong>{rubles(view.total)}</strong>
        </div>
      )}
    </section>
  )
}
