import { lazy, Suspense, StrictMode, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Building2,
  Check,
  Eye,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Info,
  SlidersHorizontal,
  Truck,
  X,
} from 'lucide-react'
import { scenarios, when, type Filter } from './model'
import { plural, rubles, type View, type Action, type Item, type Scenario } from '../shared/domain'
import { History, Shipping, Ask, Review, Dispatch } from './Panels'
import { start, change, mode, pdf } from '@gateway'
import { History as HistoryIcon, Clock3 } from 'lucide-react'
import { Positions } from './Positions'
import mark from './mark.svg'
import { Progress, MobileAction } from './Journey'

import licenses from './third-party-licenses.txt?raw'
import './styles.css'

const InvoicePreview = lazy(() => import('./InvoicePreview'))

function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal-body">
        <div className="row">
          <h2 id="modal-title">{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Закрыть">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function Payer({ order }: { order: View }) {
  const { payer } = order
  const fields = [
    ['Организация', payer.name],
    ['ИНН', payer.inn],
    ['КПП', payer.kpp],
    ['Адрес', payer.address],
    ['Эл. почта', payer.email],
  ]
  return (
    <>
      <dl>
        {fields.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="note">
        <Info />
        Реквизиты вымышлены и используются только для демонстрации.
      </p>
    </>
  )
}

function CopyNumber({ order }: { order: View }) {
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => setMessage(''), 2200)
    return () => clearTimeout(id)
  }, [message])
  async function copy() {
    try {
      await navigator.clipboard.writeText(order.number)
      setMessage('Номер скопирован')
    } catch {
      const range = document.createRange()
      range.selectNodeContents(document.getElementById('number')!)
      window.getSelection()?.removeAllRanges()
      window.getSelection()?.addRange(range)
      setMessage('Скопируйте выделенный номер')
    }
  }
  return (
    <button
      className="copy icon-btn"
      onClick={copy}
      title="Скопировать номер заявки"
      aria-label="Скопировать номер заявки"
    >
      <Copy size={18} />
      <span role="status">{message}</span>
    </button>
  )
}

function Invoice({ view, preview }: { view: View; preview: () => void }) {
  const { total, payment, counts } = view
  if (total === null || !view.invoice)
    return (
      <section className="panel invoice empty-invoice">
        <FileText size={32} />
        <h2>Счёт пока не готов</h2>
        <p>Когда подберём товары и уточним цены, здесь появятся сумма и PDF для скачивания.</p>
      </section>
    )
  return (
    <section className="panel invoice" aria-label="Счёт и оплата">
      <div className="row">
        <h2>Счёт № {view.invoice.number}</h2>
        <span className={'badge ' + payment}>{payment === 'paid' ? 'Оплачен' : 'Не оплачен'}</span>
      </div>
      <div className="total">{rubles(total)}</div>
      <p>
        За {counts.matched} из {counts.all} {plural(counts.all, ['позиции', 'позиций', 'позиций'])}.{' '}
        {counts.excluded > 0 && 'Только отгруженные товары.'}
        {counts.pending > 0 &&
          (view.stage === 'matching' || view.stage === 'waiting'
            ? 'Итог заявки может вырасти.'
            : 'Товары в подборе не включены.')}
      </p>
      <div className="dates">
        Выставлен {when(view.events.find((e) => e.kind === 'invoice')?.at)}
        {payment === 'paid' && <> · Оплачен {when(view.events.find((e) => e.kind === 'paid')?.at)}</>}
      </div>
      <div className="doc-actions">
        <button aria-label="Просмотреть счёт" onClick={preview}>
          <Eye size={18} />
          Просмотр
        </button>
        <a
          className={view.stage === 'confirmed' ? 'emphasis' : ''}
          aria-label="Скачать счёт PDF"
          href={pdf(view.number)}
          download={view.invoice.filename}
        >
          <Download size={18} />
          Скачать PDF
        </a>
      </div>
      <div className="note">
        <Info size={15} />
        {payment === 'paid'
          ? 'Учебный PDF на дату выставления, до оплаты'
          : 'Учебный счёт, не для оплаты'}
      </div>
    </section>
  )
}

type Popup = 'preview' | 'dispatch' | 'payer' | 'demo' | 'review' | 'history' | 'shipping' | 'question'
const titles = {
  preview: 'Просмотр счёта',
  dispatch: 'Состав отгрузки',
  payer: 'Реквизиты плательщика',
  demo: 'Демо-режим',
  review: 'Варианты поставки',
  history: 'История заявки',
  shipping: 'Сроки отгрузки',
  question: 'Вопрос по позиции',
}

function App({ initial }: { initial: View }) {
  const [view, setView] = useState(initial)
  const [modal, setModal] = useState<Popup | null>(null)
  const [item, setItem] = useState<Item>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const order = view
  const stage = view.stage
  const dispatched = stage === 'shipped' || stage === 'completed'
  const close = () => {
    if (!busy) {
      setError('')
      setModal(null)
    }
  }
  function act() {
    if (stage === 'review') return setModal('review')
    if (stage === 'shipping') return setModal('shipping')
    if (stage === 'shipped') return setModal('dispatch')
    if (stage === 'completed') return setModal('history')
    setFilter(stage === 'received' || !view.counts.pending ? 'all' : 'pending')
    setQuery('')
    requestAnimationFrame(() => {
      const section = document.getElementById('products')
      section?.focus({ preventScroll: true })
      section?.scrollIntoView({ block: 'start' })
    })
  }
  // Результат изменения всегда принимаем целиком, включая новую версию и историю.
  async function send(action: Action) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const next = await change(view, action)
      setView(next)
      if (action.kind !== 'questions') {
        window.scrollTo(0, 0)
        setFilter('all')
        setQuery('')
      }
      setModal(action.kind === 'questions' ? 'history' : null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Действие не выполнено')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <template id="third-party-licenses">{licenses}</template>
      <header>
        <div className="wrap row">
          <div className="brand">
            <img src={mark} alt="" />
            Снабпорт<span>Кабинет покупателя</span>
          </div>
          <button
            className="account"
            aria-haspopup="dialog"
            aria-label={'Реквизиты плательщика, ' + order.payer.name}
            onClick={() => setModal('payer')}
          >
            <span className="company">
              <Building2 size={20} />
            </span>
            <span className="mobile-name">Реквизиты</span>
            <span className="company-name">{order.payer.name}</span>
            <ChevronDown size={16} />
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="row title-row">
          <div className="title">
            <div className="order-id">
              <h1>
                Заявка № <span id="number">{order.number}</span>
              </h1>
              <CopyNumber order={view} />
            </div>
            <span className={'badge ' + stage}>{scenarios[stage].badge}</span>
          </div>
          <div className="head-tools">
            <button
              className="history-btn"
              aria-label="История заявки"
              onClick={() => setModal('history')}
            >
              <HistoryIcon size={18} />
              <span>
                История<span className="wide"> заявки</span>
              </span>
            </button>
            <button className="demo" aria-haspopup="dialog" onClick={() => setModal('demo')}>
              <SlidersHorizontal size={17} />
              <span>
                Демо<span className="wide">-режим</span>
              </span>
              <ChevronDown size={16} />
            </button>
          </div>
        </div>
        <div className="overview">
          <Progress view={view} act={act} />
          <Invoice view={view} preview={() => setModal('preview')} />
        </div>
        {view.total !== null && (
          <button
            className="shipment-link"
            onClick={() => setModal(dispatched ? 'dispatch' : 'shipping')}
          >
            <Truck size={19} />
            {dispatched ? 'Состав отгрузки' : 'Сроки отгрузки'}
            <span>{dispatched ? 'Товары по счёту' : 'Сводка по позициям'}</span>
            <ChevronRight size={18} />
          </button>
        )}
        <Positions
          view={view}
          filter={filter}
          setFilter={setFilter}
          query={query}
          setQuery={setQuery}
          ask={(line) => {
            setItem(line)
            setModal('question')
          }}
        />
        <MobileAction view={view} act={act} />
        <footer className="row">
          <span>{mode}</span>
          <button className="link" onClick={() => setModal('payer')}>
            <Building2 size={16} />
            Реквизиты плательщика
          </button>
        </footer>
      </main>
      {modal && (
        <Modal key={modal} title={titles[modal]} close={close}>
          {modal === 'preview' && (
            <Suspense fallback={<p role="status">Загружаем просмотр…</p>}>
              <InvoicePreview view={view} />
            </Suspense>
          )}
          {modal === 'dispatch' && <Dispatch view={view} close={close} busy={busy} send={send} />}
          {modal === 'payer' && <Payer order={view} />}
          {modal === 'review' && <Review view={view} busy={busy} send={send} />}
          {modal === 'question' && item && <Ask item={item} busy={busy} send={send} />}
          {modal === 'history' && <History view={view} />}
          {modal === 'shipping' && <Shipping view={view} />}
          {modal === 'demo' && (
            <>
              <p>
                Выберите состояние заявки. При выборе сценария текущая история и вопросы заменяются
                демонстрационными событиями.
              </p>
              <div className="options">
                {(Object.keys(scenarios) as Scenario[]).map((id, i) => (
                  <button
                    key={id}
                    disabled={busy}
                    onClick={() => send({ kind: 'scenario', stage: id })}
                    aria-pressed={id === stage}
                  >
                    <span>{i + 1}</span>
                    {scenarios[id].name}
                    {id === stage && <Check size={18} />}
                  </button>
                ))}
              </div>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </>
  )
}

document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = mark
const root = createRoot(document.getElementById('root')!)
async function boot() {
  root.render(
    <div className="boot" role="status">
      <Clock3 />
      Загружаем заявку…
    </div>,
  )
  try {
    const initial = await start()
    document.title = 'Заявка № ' + initial.number + ' · Снабпорт'
    root.render(
      <StrictMode>
        <App initial={initial} />
      </StrictMode>,
    )
  } catch {
    root.render(
      <div className="boot" role="alert">
        Не удалось загрузить заявку. Проверьте соединение и доступ к сервису.
        <button className="link" onClick={boot}>
          Повторить
        </button>
      </div>,
    )
  }
}
void boot()
