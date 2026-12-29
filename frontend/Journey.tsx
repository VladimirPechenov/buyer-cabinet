import { useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileText,
  PackageSearch,
  Truck,
  Flag,
} from 'lucide-react'
import { scenarios, steps, message, pendingText } from './model'
import { type View } from '../shared/domain'
import { pdf } from '@gateway'
import parcels from './parcels.svg'

type Props = { view: View; act: () => void }
const icons = [FileText, PackageSearch, ClipboardCheck, Truck, Flag]
function StageList({ view }: { view: View }) {
  const { stage } = view
  const step = scenarios[stage].step
  const [expanded, setExpanded] = useState(false)
  const labels = steps.slice()
  if (stage === 'confirmed') labels[2] = 'Согласовано'
  if (stage === 'shipped') labels[3] = 'Отгружено'
  if (stage === 'completed') labels[4] = 'Завершена'
  return (
    <div className="journey">
      <button
        className="expand-steps"
        aria-expanded={expanded}
        aria-controls="stages"
        onClick={() => setExpanded(!expanded)}
      >
        <span>
          Этап {step + 1} из {labels.length}
        </span>
        <span>
          {step === labels.length - 1 ? 'Заявка завершена' : 'Далее — ' + labels[step + 1].toLowerCase()}
        </span>
        <ChevronDown size={18} />
      </button>
      <ol id="stages" className={'steps' + (expanded ? ' expanded' : '')}>
        {labels.map((label, index) => {
          const done = index < step
          const Icon = done ? Check : icons[index]
          return (
            <li
              key={index}
              aria-current={index === step ? 'step' : undefined}
              className={done ? 'done' : index === step ? 'current' : 'future'}
            >
              <span className="step-icon">
                <Icon size={18} strokeWidth={done ? 2.6 : 1.9} />
              </span>
              <span>
                <span className="sr">
                  {done ? 'Пройдено. ' : index === step ? 'Сейчас. ' : 'Далее. '}
                </span>
                {label}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function ActionButton({ view, act }: { view: View; act: () => void }) {
  const pending = view.counts.pending ? pendingText(view.counts.pending) : 'Состав заявки'
  const label = {
    received: 'Проверить список',
    matching: pending,
    review: 'Согласовать поставку',
    waiting: pending,
    confirmed: 'Скачать счёт',
    shipping: 'Посмотреть сроки',
    shipped: 'Проверить отгрузку',
    completed: 'История заявки',
  }[view.stage]
  if (view.stage === 'confirmed' && view.invoice)
    return (
      <a className="main-action" href={pdf(view.number)} download={view.invoice.filename}>
        <Download size={18} />
        {label}
      </a>
    )
  return (
    <button className="main-action" onClick={act}>
      {label}
      <ChevronRight size={17} />
    </button>
  )
}

// Когда верхняя карточка скрылась, действие остаётся доступным внизу телефона.
export function MobileAction({ view, act }: Props) {
  const [active, setActive] = useState(false)
  useEffect(() => {
    const target = document.querySelector('.overview')
    if (!target) return
    const observer = new IntersectionObserver(([entry]) =>
      setActive(entry.boundingClientRect.bottom < 1),
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  if (!active || view.stage === 'received') return null
  return (
    <div className="mobile-action">
      <ActionButton view={view} act={act} />
    </div>
  )
}

export function Progress({ view, act }: Props) {
  const { stage, counts } = view
  return (
    <section className="panel progress" aria-label="Ход обработки">
      <img className="art" src={parcels} alt="" />
      <div className="story" aria-live="polite">
        <h2>{scenarios[stage].title}</h2>
        <p>
          {stage === 'matching' && (
            <strong>
              Подобрано {counts.matched} из {counts.all}.{' '}
            </strong>
          )}
          {message(view)}
        </p>
        {stage !== 'confirmed' && <ActionButton view={view} act={act} />}
      </div>
      <StageList key={stage} view={view} />
    </section>
  )
}
