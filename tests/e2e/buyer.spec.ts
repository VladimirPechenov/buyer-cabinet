import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

for (const offline of [false, true]) {
  test(offline ? 'Автономный файл' : 'Серверный кабинет', async ({ page }) => {
    const failures: string[] = []
    page.on('pageerror', (e) => failures.push(e.message))
    page.on('request', (r) => {
      if (offline && /^https?:/.test(r.url())) failures.push(r.url())
    })
    await page.goto(offline ? pathToFileURL(resolve('offline/index.html')).href : '/')
    await expect(page.locator('tbody tr')).toHaveCount(10)
    await expect(page.locator('.total')).toHaveText('131 786 ₽')
    const dismiss = () => page.getByRole('button', { name: 'Закрыть' }).click()
    await page.locator('.account').click()
    await expect(page.locator('dialog')).toContainText('buyer@example.com')
    await dismiss()
    await page.locator('.shipment-link').click()
    await expect(page.locator('.slot b').first()).toHaveText('65 844 ₽')
    await expect(page.locator('.slot b').nth(1)).toHaveText('65 942 ₽')
    await dismiss()
    const download = async (selector: string) => {
      const file = page.waitForEvent('download')
      await page.locator(selector).click()
      return readFile(await (await file).path())
    }
    expect((await download('.invoice a')).equals(await readFile('shared/invoice-demo.pdf'))).toBe(true)
    await page.locator('.story .main-action').click()
    await expect(page.locator('tbody tr')).toHaveCount(1)
    const csv = (await download('.csv')).toString('utf8')
    expect(csv.split('\r\n')).toHaveLength(2)
    expect(csv).toContain('160/110')
    await page.locator('.ask').click()
    await page.locator('textarea').fill('Можно уточнить срок?')
    await page.locator('dialog .primary').click()
    await expect(page.locator('.timeline')).toContainText('Можно уточнить срок?')
    await dismiss()
    if (!offline) {
      await page.reload()
      await page.locator('.history-btn').click()
      await expect(page.locator('dialog')).toContainText('Можно уточнить срок?')
      await dismiss()
    }
    const select = async (name: string) => {
      await page.locator('.demo').click()
      await page.locator('.options button').filter({ hasText: name }).click()
      await expect(page.locator('dialog')).toHaveCount(0)
    }
    await select('Заявка принята')
    await expect(page.locator('.invoice a')).toHaveCount(0)
    await expect(page.locator('.pending')).toHaveCount(10)
    await select('Согласование')
    await page.locator('.story .main-action').click()
    await page.locator('dialog .back').click()
    await expect(page.locator('.story h2')).toContainText('Ждём')
    await select('Согласование')
    await page.locator('.story .main-action').click()
    await page.locator('dialog .primary').click()
    await expect(page.locator('.story h2')).toHaveText('Предложение согласовано')
    await expect(page.locator('.invoice .badge')).toHaveText('Не оплачен')
    await select('Подготовка к отгрузке')
    await expect(page.locator('.invoice .badge')).toHaveText('Оплачен')
    await page.locator('input').fill('demo-008')
    await expect(page.locator('tbody tr')).toHaveCount(1)
    await page.locator('input').fill('отсутствует')
    await page.locator('.no-results button').click()
    await expect(page.locator('tbody tr')).toHaveCount(10)
    expect(failures).toEqual([])
  })
}
test('Раскладка без горизонтального скролла', async ({ page }) => {
  await page.goto('/')
  await page.waitForSelector('.positions')
  await page.evaluate(() => document.fonts.ready)
  for (const width of [
    320, 360, 375, 390, 480, 600, 700, 701, 768, 850, 851, 980, 981, 1024, 1200, 1440, 1920,
  ]) {
    await page.setViewportSize({ width, height: 830 })
    const errors = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          'html,.panel,button,.tools,.title-row,td,.steps li span,.search,.doc-actions',
        ),
      ]
        .filter((el) => el.clientWidth > 2 && el.scrollWidth > el.clientWidth + 3)
        .map((el) => el.className),
    )
    expect(errors, 'Ширина ' + width).toEqual([])
  }
})
for (const offline of [false, true]) {
  test(
    (offline ? 'Файл' : 'API') + ' — просмотр документа, поиск и завершение',
    async ({ page, isMobile }) => {
      const errors: string[] = []
      page.on('pageerror', (err) => errors.push(err.message))
      page.on('request', (req) => {
        if (offline && /^https?:/.test(req.url())) errors.push(req.url())
      })
      await page.goto(offline ? pathToFileURL(resolve('offline/index.html')).href : '/')
      const select = async (name: string) => {
        await page.locator('.demo').click()
        await page.locator('.options button').filter({ hasText: name }).click()
        await expect(page.locator('dialog')).toHaveCount(0)
        await expect(page.locator('.steps .current[aria-current="step"]')).toHaveCount(1)
        await expect(page.locator('.steps .done[aria-current]')).toHaveCount(0)
      }
      if (isMobile) {
        await page.locator('.expand-steps').click()
        await expect(page.locator('.steps')).toBeVisible()
        await page.locator('.expand-steps').click()
        await expect(page.locator('.history-btn>span')).toBeVisible()
      }
      await page.locator('.doc-actions button').click()
      const canvas = page.locator('canvas')
      await expect(canvas).toBeVisible()
      expect(
        await canvas.evaluate(
          (c) =>
            c instanceof HTMLCanvasElement &&
            c.width > 1000 &&
            c.height > 1400 &&
            c.toDataURL().length > 100000,
        ),
      ).toBe(true)
      await page.getByLabel('Увеличить').click()
      await expect(page.locator('output')).toHaveText('150%')
      await page.getByLabel('Уменьшить').click()
      const downloading = page.waitForEvent('download')
      await page.locator('.reader-tools a').click()
      expect(
        (await readFile(await (await downloading).path())).equals(
          await readFile('shared/invoice-demo.pdf'),
        ),
      ).toBe(true)
      await page.keyboard.press('Escape')
      const search = page.locator('.search input')
      await search.fill('110 труба')
      await expect(page.locator('tbody tr')).toHaveCount(2)
      await expect(page.locator('td.request mark').first()).toHaveText('Труба')
      await search.fill('#10')
      await expect(page.locator('.index mark')).toHaveText('10')
      await search.fill('2 м')
      await expect(page.locator('td.index')).toHaveText('2')
      await select('Ожидание оплаты')
      await expect(page.locator('.steps .current')).toContainText('Согласовано')
      await expect(page.locator('.doc-actions .emphasis')).toBeVisible()
      if (isMobile) {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await expect(page.locator('.mobile-action a')).toBeVisible()
        await page.evaluate(() => window.scrollTo(0, 0))
      }
      await select('Товары отгружены')
      await page.locator('.story .main-action').click()
      await expect(page.locator('.dispatch-date')).toHaveCount(2)
      await expect(page.locator('.dispatch-lines>div')).toHaveCount(9)
      await expect(page.locator('.outside')).toContainText('DN160/110')
      await expect(page.locator('dialog .primary')).toBeDisabled()
      await page.locator('dialog .back').click()
      await expect(page.locator('.story h2')).toHaveText('Товары отгружены')
      await page.locator('.story .main-action').click()
      await page.locator('.consent input').check()
      await page.locator('dialog .primary').click()
      await expect(page.locator('.story h2')).toHaveText('Заявка завершена')
      if (!offline) await page.reload()
      await page.locator('.filters button').last().click()
      await expect(page.locator('.waiting')).toContainText('Исключено')
      await expect(page.locator('tbody tr')).toHaveCount(1)
      await expect(page.locator('tbody tr')).not.toContainText('₽')
      await expect(page.locator('.total')).toHaveText('131 786 ₽')
      await page.locator('.story .main-action').click()
      await expect(page.locator('.timeline')).toContainText('Заявка завершена')
      expect(errors).toEqual([])
    },
  )
}
