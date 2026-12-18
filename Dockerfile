# Stage 1: Build shared React/TS web bundle
FROM node:22-alpine AS web-builder
WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10 --activate

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/

RUN pnpm install --filter @fork-cast/web... --no-frozen-lockfile

COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @fork-cast/web build

# Stage 2: Build static Go binary with embedded web assets
FROM golang:1.27-alpine AS go-builder
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download

COPY server/ ./
COPY --from=web-builder /workspace/server/web/dist ./web/dist
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/fork-cast ./cmd/fork-cast

# Stage 3: Minimal non-root runtime
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -u 10001 -H -s /sbin/nologin forkcast \
 && mkdir -p /app/data \
 && chown -R forkcast:forkcast /app

WORKDIR /app
COPY --from=go-builder /out/fork-cast /app/fork-cast

USER forkcast

ENV HOST=0.0.0.0
ENV PORT=8000
ENV ADMIN_ADDR=0.0.0.0:8001
ENV DATA_DIR=/app/data
ENV TZ=Asia/Shanghai

EXPOSE 8000 8001

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8000/api/health | grep -q '"status":"ok"' || exit 1

ENTRYPOINT ["/app/fork-cast"]
