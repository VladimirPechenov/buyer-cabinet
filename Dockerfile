# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PRISMA_HIDE_UPDATE_MESSAGE=true

# Клиент Prisma генерируется под Linux внутри сборки.
FROM base AS build
COPY package.json package-lock.json ./
COPY prisma/schema.prisma ./prisma/
RUN npm ci --no-audit --no-fund && npm run generate
COPY . .
RUN npm run build && npm test

# Отдельный разовый контейнер применяет версионные миграции и seed.
FROM build AS migrate
USER node
CMD ["npm","run","db:setup"]

FROM build AS deps
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY backend ./backend
COPY shared/domain.ts ./shared/
USER node
EXPOSE 3000
CMD ["node","backend/server.ts"]
