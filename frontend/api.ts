import type { Action, View } from '../shared/domain'
const endpoint = (no: string) => '/api/orders/' + encodeURIComponent(no)
// Cookie сессии обслуживает браузер. Ошибки сервера показываем в диалоге.
async function request<T>(url: string, body?: object): Promise<T> {
  const response = await fetch(
    url,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
  const data = await response.json()
  if (!response.ok) throw Error(data.message || 'Запрос не выполнен')
  return data
}
export async function start() {
  const { number } = await request<{ number: string }>('/api/session')
  return request<View>(endpoint(number))
}
export function change(view: View, action: Action) {
  const { kind, ...body } = action
  return request<View>(endpoint(view.number) + '/' + kind, { ...body, revision: view.revision })
}
export const pdf = (no: string) => endpoint(no) + '/invoice'
export const mode = 'Серверная демоверсия'
