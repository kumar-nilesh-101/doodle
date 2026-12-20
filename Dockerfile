# syntax=docker/dockerfile:1
# The app: one Node process serving the API and the built web app. TypeScript runs as is
# (Node strips the types), so only the web app has a build step.

# ── Dependencies (all workspaces, for the web build) ────────────────────
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/rounds/package.json packages/rounds/
COPY packages/content/package.json packages/content/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/runner/package.json apps/runner/
RUN npm ci --no-audit --no-fund

# ── Web app ─────────────────────────────────────────────────────────────
FROM deps AS web
COPY packages/rounds packages/rounds
COPY apps/web apps/web
RUN npm -w @doodle/web run build

# ── Production dependencies of the API only ─────────────────────────────
FROM deps AS prod
RUN npm ci --omit=dev --no-audit --no-fund -w @doodle/api

# ── Runtime ─────────────────────────────────────────────────────────────
FROM node:26-alpine
ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    CONTENT_DIR=/app/content \
    WEB_DIST=/app/web
WORKDIR /app
COPY --from=prod /app/package.json ./
COPY --from=prod /app/node_modules ./node_modules
COPY packages/rounds packages/rounds
COPY packages/content packages/content
COPY apps/api apps/api
COPY content content
COPY --from=web /app/apps/web/dist web
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/src/server.ts"]
