# Test only: the production build of the member web app, plus a stand-in for Cognito.
# Build from the repository root: docker build -f tests/e2e/mvp/Dockerfile .
FROM node:22.18.0-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY gateway/openapi /repo/gateway/openapi
COPY apps/web ./
RUN npm run build
COPY tests/e2e/mvp/server.mjs tests/e2e/mvp/idp.mjs ./e2e/
RUN chown -R node .next
USER node
CMD ["node", "e2e/server.mjs"]
