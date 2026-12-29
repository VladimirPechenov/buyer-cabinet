import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

// Локальный сервер намеренно не обслуживает корень, API или ресурсы за пределами подпапки.
assert.deepEqual(await readdir('offline'), ['index.html'])
const html = await readFile('offline/index.html')
const pdf = await readFile('shared/invoice-demo.pdf')
const prefix = '/buyer-cabinet/'
const failures = []
const server = createServer((req, res) => {
  if (req.url !== prefix) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + prefix
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
  const page = await browser.newPage({ serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (err) => failures.push(err.message))
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.url() === url && request.isNavigationRequest()) return route.continue()
    if (/^https?:/.test(request.url())) {
      failures.push('Лишний сетевой запрос при показе Pages')
      return route.abort()
    }
    return route.continue()
  })
  await page.goto(url)
  await expect(page.locator('tbody tr')).toHaveCount(10)
  await expect(page.locator('.total')).toHaveText('131 786 ₽')
  await page.locator('.doc-actions button').click()
  await expect(page.locator('canvas')).toBeVisible()
  const file = page.waitForEvent('download')
  await page.locator('.reader-tools a').click()
  assert.ok(pdf.equals(await readFile(await (await file).path())), 'PDF отличается от оригинала')
  await page.keyboard.press('Escape')
  await page.locator('.demo').click()
  await page.locator('.options button').filter({ hasText: 'Заявка принята' }).click()
  await expect(page.locator('.pending')).toHaveCount(10)
  await page.reload()
  await expect(page.locator('.pending')).toHaveCount(1)
  await expect(page.locator('.total')).toHaveText('131 786 ₽')
  assert.deepEqual(failures, [])
  console.log('Pages OK — подпапка, автономность, сумма, просмотр и байты PDF, сброс состояния.')
} finally {
  await browser?.close()
  server.close()
}
