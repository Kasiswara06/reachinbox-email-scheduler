FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/

RUN npm install --workspaces --include-workspace-root

COPY packages/shared packages/shared
COPY apps/backend apps/backend

RUN npm run build:shared
RUN npm --workspace=apps/backend run prisma:generate
RUN npm run build:backend

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY apps/backend/package.json apps/backend/
COPY apps/backend/prisma apps/backend/prisma
COPY --from=builder /app/apps/backend/dist apps/backend/dist
COPY --from=builder /app/node_modules ./node_modules

WORKDIR /app/apps/backend
EXPOSE 4000

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
