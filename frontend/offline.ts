import { apply, calculate, fixture, timeline, type Action, type View } from '../shared/domain'
import raw from '../shared/order.json'
import url from '../shared/invoice-demo.pdf?url'
const order = fixture(raw)
// Автономный демонстрационный файл живёт в памяти открытой страницы.
export async function start(): Promise<View> {
  return { ...calculate(order, 'matching'), events: timeline(order, 'matching'), revision: 0 }
}
export async function change(view: View, action: Action): Promise<View> {
  const next = apply(order, view.stage, action)
  return {
    ...calculate(order, next.stage),
    revision: view.revision + 1,
    events: action.kind === 'scenario' ? next.events : [...next.events, ...view.events],
  }
}
export const pdf = (_no: string) => url
export const mode = 'Автономная демоверсия'
