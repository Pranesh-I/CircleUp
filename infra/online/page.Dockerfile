# The production build of the member web app or the admin portal (CU-256). Build from the repository root:
#   docker build -f infra/online/page.Dockerfile --build-arg APP=web -t circleup-web:online .
# No setting and no secret is inside: the server gives them at the start.
FROM node:22.18.0-bookworm-slim@sha256:752ea8a2f758c34002a0461bd9f1cee4f9a3c36d48494586f60ffce1fc708e0e AS build
ARG APP
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo/apps/$APP
COPY apps/$APP/package.json apps/$APP/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY gateway/openapi /repo/gateway/openapi
COPY apps/$APP ./
RUN npm run build && npm prune --omit=dev --no-audit --no-fund && rm -rf .next/cache

FROM node:22.18.0-bookworm-slim@sha256:752ea8a2f758c34002a0461bd9f1cee4f9a3c36d48494586f60ffce1fc708e0e
ARG APP
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/$APP/package.json /repo/apps/$APP/next.config.ts ./
COPY --from=build /repo/apps/$APP/node_modules ./node_modules
# The server writes its cache here.
COPY --from=build --chown=node:node /repo/apps/$APP/.next ./.next
USER node
CMD ["npx", "--no-install", "next", "start", "--hostname", "0.0.0.0"]
