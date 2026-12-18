# =============================================================
# Coding Platform Backend - API server + Judge worker
# Same image runs both processes:
#   API   : default CMD
#   Worker: command: ["node", "workers/judgeWorker.js"]
# =============================================================

FROM node:22-alpine AS deps

# openssl is required by Prisma engines on alpine
RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# -------------------------------------------------------------

FROM node:22-alpine AS runner

RUN apk add --no-cache openssl libc6-compat curl

ENV NODE_ENV=production

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && chown -R node:node /app

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://localhost:${PORT:-8080}/health || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["npm", "run", "start"]
