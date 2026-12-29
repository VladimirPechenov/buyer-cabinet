import { createApp } from './app.ts'
const app = await createApp(true)
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 3000) })
// Дожидаемся закрытия соединений и отключения Prisma.
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void app.close())
