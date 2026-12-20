# syntax=docker/dockerfile:1
# The code runner: compiles and tests LLD code in Java, TypeScript and Go, and hosts debug
# sessions. Build from the repo root: docker build -f apps/runner/Dockerfile .
# See docker-compose.yml for the limits it runs under: no network, read-only filesystem,
# capped memory, CPU and processes.

FROM eclipse-temurin:25-jdk-alpine AS jdk

FROM golang:1.27-alpine AS go
RUN CGO_ENABLED=0 GOBIN=/out go install github.com/go-delve/delve/cmd/dlv@v1.28.0

# ── Test harness and debug adapters ─────────────────────────────────────
FROM node:26-alpine AS tools
RUN apk add --no-cache curl
WORKDIR /opt/doodle
ARG JUNIT_VERSION=6.1.3
ARG JUNIT_SHA256=e62b96ac475dbcde8599ea905d088f65d90778f86e259b856a49fa5c4ea256ec
ARG JS_DEBUG_VERSION=1.151.0
ARG JS_DEBUG_SHA256=e106f4b93e28240a6d02587709c9b243b866f0fa4a2db3fc44d6e7f69bef27d4
RUN curl -fsSL -o junit-console.jar \
      "https://repo1.maven.org/maven2/org/junit/platform/junit-platform-console-standalone/${JUNIT_VERSION}/junit-platform-console-standalone-${JUNIT_VERSION}.jar" \
 && echo "${JUNIT_SHA256}  junit-console.jar" | sha256sum -c - \
 && curl -fsSL -o js-debug.tar.gz \
      "https://github.com/microsoft/vscode-js-debug/releases/download/v${JS_DEBUG_VERSION}/js-debug-dap-v${JS_DEBUG_VERSION}.tar.gz" \
 && echo "${JS_DEBUG_SHA256}  js-debug.tar.gz" | sha256sum -c - \
 && mkdir js-debug && tar -xzf js-debug.tar.gz -C js-debug --strip-components=1 && rm js-debug.tar.gz \
 && echo '{"type":"commonjs"}' > js-debug/package.json

# ── Runner dependencies ─────────────────────────────────────────────────
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/rounds/package.json packages/rounds/
COPY packages/content/package.json packages/content/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/runner/package.json apps/runner/
RUN npm ci --omit=dev --no-audit --no-fund -w @doodle/runner

# ── Runtime ─────────────────────────────────────────────────────────────
FROM node:26-alpine
RUN adduser -D -H -u 10001 runner && mkdir -p /cache && chown runner /cache
ENV JAVA_HOME=/opt/java/openjdk
ENV PATH=/opt/java/openjdk/bin:/usr/local/go/bin:$PATH
COPY --from=jdk /opt/java/openjdk /opt/java/openjdk
COPY --from=go /usr/local/go /usr/local/go
COPY --from=go /out/dlv /usr/local/bin/dlv
COPY --from=tools /opt/doodle /opt/doodle
WORKDIR /app
COPY --from=deps /app/package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY packages/rounds packages/rounds
COPY apps/runner apps/runner
RUN javac --add-modules jdk.jdi -d /opt/doodle/java-adapter apps/runner/adapters/java/DapServer.java
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8788 \
    RUNNER_TMP=/tmp \
    RUNNER_WARMUP=1 \
    GOCACHE=/cache/go \
    JUNIT_JAR=/opt/doodle/junit-console.jar \
    JS_DEBUG_DIR=/opt/doodle/js-debug \
    JAVA_ADAPTER_DIR=/opt/doodle/java-adapter
USER runner
EXPOSE 8788
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8788/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/runner/src/server.ts"]
