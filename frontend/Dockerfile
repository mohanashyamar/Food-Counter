FROM node:20-slim AS build

WORKDIR /app

COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile

ARG CACHEBUST=0
COPY . .
RUN yarn build

FROM node:20-slim AS runtime

ENV NODE_ENV=production \
    PORT=3010

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# node_modules (not --production) kept so gateway.js's transitive
# http-proxy-middleware (pulled in via react-scripts) resolves at runtime.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY gateway.js gateway-https.js ./

RUN useradd --create-home --uid 10001 appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 3010 3443 3444

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsSk https://127.0.0.1:${PORT:-3010}/ || curl -fsS http://127.0.0.1:${PORT:-3010}/ || exit 1

CMD ["node", "gateway.js"]