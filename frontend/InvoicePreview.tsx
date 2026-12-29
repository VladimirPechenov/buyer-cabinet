import { useEffect, useRef, useState } from 'react'
import { Download, ZoomIn, ZoomOut } from 'lucide-react'
import type { View } from '../shared/domain'
import { pdf } from '@gateway'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// На сервере PDF.js использует отдельный worker с того же хоста.
// Для file:// импортируем обработчик в основной поток без сетевого запроса.
if (import.meta.env.MODE !== 'offline') GlobalWorkerOptions.workerSrc = workerUrl

export default function InvoicePreview({ view }: { view: View }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [zoom, setZoom] = useState(1)
  const url = pdf(view.number)
  useEffect(() => {
    let stopped = false
    const controller = new AbortController()
    let task: ReturnType<typeof getDocument> | undefined
    async function render() {
      if (import.meta.env.MODE === 'offline') await import('pdfjs-dist/build/pdf.worker.min.mjs')
      if (stopped) return
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) throw Error('PDF')
      const bytes = await response.arrayBuffer()
      if (stopped) return
      task = getDocument({ data: new Uint8Array(bytes) })
      const doc = await task.promise
      // Учебный счёт одностраничный. В случае замены не показываем неполный документ.
      if (doc.numPages !== 1) throw Error('Изменилось число страниц')
      const page = await doc.getPage(1)
      if (stopped || !ref.current) return
      const viewport = page.getViewport({ scale: 3 })
      const canvas = ref.current
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      if (!stopped) setStatus('ready')
    }
    render().catch(() => {
      if (!stopped) setStatus('error')
    })
    return () => {
      stopped = true
      controller.abort()
      void task?.destroy()
    }
  }, [url])
  return (
    <div className="reader">
      <div className="reader-tools">
        <button
          className="icon-btn"
          disabled={zoom <= 1}
          onClick={() => setZoom(zoom - 0.5)}
          aria-label="Уменьшить"
        >
          <ZoomOut size={18} />
        </button>
        <output>{zoom * 100}%</output>
        <button
          className="icon-btn"
          disabled={zoom >= 3}
          onClick={() => setZoom(zoom + 0.5)}
          aria-label="Увеличить"
        >
          <ZoomIn size={18} />
        </button>
        <a href={url} download={view.invoice?.filename}>
          <Download size={17} />
          Скачать PDF
        </a>
      </div>
      {status === 'loading' && <p role="status">Открываем счёт…</p>}
      {status === 'error' && (
        <p role="alert">Просмотр недоступен. Скачайте оригинал или обновите страницу.</p>
      )}
      <div
        className="paper"
        hidden={status !== 'ready'}
        tabIndex={0}
        role="region"
        aria-label="Страница счёта"
      >
        <canvas
          ref={ref}
          style={{ width: zoom * 100 + '%' }}
          role="img"
          aria-label={'Учебный счёт № ' + view.invoice?.number}
        />
      </div>
      <div className="preview-caption">Учебный документ на дату выставления. Не для оплаты.</div>
    </div>
  )
}
