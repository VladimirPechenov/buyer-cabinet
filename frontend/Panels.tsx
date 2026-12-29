import { useState } from 'react'
import { Info, Truck, MessageCircle, Check } from 'lucide-react'
import { accusative, qty, rubles, type View, type Item, type Action } from '../shared/domain'
import { groupShipping, when } from './model'
type Send = (action: Action) => void

// Вопросы и демонстрационные события используют одну временную шкалу.
export function History({ view }: { view: View }) {
  return (
    <>
      <p>События текущего сценария, от новых к старым. Время местное, даты демонстрационные.</p>
      <ol className="timeline">
        {view.events.map((e, i) => (
          <li key={i}>
            <span>{e.kind === 'question' ? <MessageCircle size={16} /> : <Check size={16} />}</span>
            <div>
              <time dateTime={e.at}>{when(e.at)}</time>
              {e.kind === 'question' && <strong>Ваш вопрос по позиции № {e.lineId}</strong>}
              <div>{e.text}</div>
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}
export function Shipping({ view }: { view: View }) {
  return (
    <>
      <p>
        Сроки указаны в рабочих днях после оплаты. Фактический состав отправлений согласуется отдельно.
      </p>
      {groupShipping(view.items).map(({ label, rows, total }) => (
        <div key={label} className="slot">
          <div className="row">
            <strong>
              <Truck size={16} />
              {label}
            </strong>
            <b>{total === null ? '—' : rubles(total)}</b>
          </div>
          <div>
            {qty(rows.length)} · № {rows.map((i) => i.id).join(', ')}
          </div>
        </div>
      ))}
      <div className="row slot-total">
        Итого по счёту <strong>{view.total === null ? '—' : rubles(view.total)}</strong>
      </div>
    </>
  )
}
export function Ask({ item, send, busy }: { item: Item; send: Send; busy: boolean }) {
  const [text, setText] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (text.trim().length >= 3) send({ kind: 'questions', lineId: item.id, text: text.trim() })
      }}
    >
      <p>
        № {item.id} · {item.clientName} · {item.quantity} {item.unit}
      </p>
      <label htmlFor="question">Ваш вопрос</label>
      <textarea
        id="question"
        required
        minLength={3}
        maxLength={500}
        placeholder="Например, можно ли подобрать аналог с меньшим сроком отгрузки?"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="limit">{text.length} / 500</div>
      <p className="note">
        <Info />
        Демо сохраняет вопрос в истории заявки. Сообщение менеджеру не отправляется. Не вводите личные
        данные.
      </p>
      <button disabled={busy || text.trim().length < 3} className="primary">
        Сохранить вопрос
      </button>
    </form>
  )
}
export function Review({ view, send, busy }: { view: View; send: Send; busy: boolean }) {
  const pending = view.items.filter((i) => i.status === 'pending')
  return (
    <>
      <p>
        К согласованию — {qty(view.counts.matched)} на <strong>{rubles(view.total!)}</strong>.
      </p>
      {!!pending.length && (
        <>
          <b>Пока вне счёта</b>
          {pending.map((i) => (
            <div key={i.id}>
              № {i.id} · {i.clientName} · {i.quantity} {i.unit}
            </div>
          ))}
          <p>
            При частичном согласовании оставшиеся товары подберём отдельно. Если дождётесь всех товаров,
            вернёмся к согласованию позже.
          </p>
        </>
      )}
      <div className="note">
        <Info />
        Учебное решение. Реального заказа и оплаты не будет.
      </div>
      <button
        disabled={busy}
        className="primary"
        onClick={() => send({ kind: 'approve', choice: 'accept' })}
      >
        Согласовать {accusative(view.counts.matched)}
      </button>
      {!!pending.length && (
        <button
          disabled={busy}
          className="back"
          onClick={() => send({ kind: 'approve', choice: 'wait' })}
        >
          Дождаться полного подбора
        </button>
      )}
    </>
  )
}

// Завершение требует явного выбора. Закрытие окна сохраняет подбор.
export function Dispatch({
  view,
  send,
  busy,
  close,
}: {
  view: View
  send: Send
  busy: boolean
  close: () => void
}) {
  const [accepted, setAccepted] = useState(false)
  const done = view.stage === 'completed'
  const shipped = view.items.filter((i) => i.status === 'matched')
  const rest = view.items.filter((i) => i.status !== 'matched')
  return (
    <>
      <p>Счёт № {view.invoice?.number}. Даты отгрузки демонстрационные.</p>
      {view.events
        .filter((e) => e.kind === 'shipped')
        .reverse()
        .map((e) => (
          <div className="dispatch-date" key={e.text}>
            <strong>{when(e.at)}</strong> {e.text.split(' · ')[1] ?? e.text}
          </div>
        ))}
      <details className="dispatch-lines">
        <summary>
          {qty(shipped.length)} на {rubles(view.total!)}
        </summary>
        {shipped.map((i) => (
          <div key={i.id}>
            № {i.id} · {i.supplierName} · {i.quantity} {i.unit}
          </div>
        ))}
      </details>
      {rest.length > 0 && (
        <div className="outside">
          <strong>{done ? 'Исключено по вашему решению' : 'Ещё в подборе'}</strong>
          {rest.map((i) => (
            <div key={i.id}>
              № {i.id} · {i.clientName} · {i.quantity} {i.unit}
            </div>
          ))}
          <p>В счёт и отгрузку не входит.</p>
        </div>
      )}
      {done ? (
        <p className="note">
          <Info />
          Заявка завершена. Итог по счёту не изменился.
        </p>
      ) : (
        <>
          <label className="consent">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            {rest.length
              ? 'Прекратить подбор оставшихся товаров и завершить заявку без них'
              : 'Завершить заявку по отгруженным товарам'}
          </label>
          <button
            className="primary"
            disabled={busy || !accepted}
            onClick={() => send({ kind: 'complete', excludeIds: rest.map((i) => i.id) })}
          >
            Завершить заявку
          </button>
          <button className="back" disabled={busy} onClick={close}>
            {rest.length ? 'Продолжить подбор' : 'Вернуться к заявке'}
          </button>
        </>
      )}
    </>
  )
}
