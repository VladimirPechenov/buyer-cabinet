import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { spawnSync } from 'node:child_process'

// Отдельный файл исключает случайное применение миграций к локальной базе из .env.
// По умолчанию проверяется только формат. Содержимое строки подключения не печатается.
const file = new URL('../.env.neon', import.meta.url)
const source = await readFile(file, 'utf8').catch(() => '')
const direct = parseEnv(source).DATABASE_URL_UNPOOLED
const url = direct && URL.canParse(direct) ? new URL(direct) : null
if (
  !url ||
  !['postgresql:', 'postgres:'].includes(url.protocol) ||
  !url.hostname.endsWith('.neon.tech') ||
  url.hostname.split('.')[0].endsWith('-pooler') ||
  !url.username ||
  !url.password ||
  url.pathname.length < 2 ||
  !['require', 'verify-full'].includes(url.searchParams.get('sslmode'))
) {
  console.error('В .env.neon нужна прямая строка DATABASE_URL_UNPOOLED из Neon с TLS, без -pooler.')
  process.exit(1)
}
if (process.argv.length === 2) {
  console.log('Формат прямого адреса Neon корректен. Подключение не выполнялось.')
} else if (process.argv.length === 3 && process.argv[2] === '--apply' && process.env.npm_execpath) {
  // Prisma 6 читает DATABASE_URL. Подмена действует только в дочернем процессе.
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'db:setup'], {
    env: { ...process.env, DATABASE_URL: direct },
    stdio: 'inherit',
  })
  process.exitCode = result.status ?? 1
} else {
  console.error('Для применения миграций и загрузки примера нужна команда npm run db:neon -- --apply')
  process.exitCode = 1
}
