FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS dependencies

WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/app/package.json packages/app/package.json
COPY packages/core/package.json packages/core/package.json

RUN npm ci

FROM dependencies AS dev

CMD ["/bin/sh", "-lc", "npm ci && npm run dev --workspace @psv-exporter/app -- --host 0.0.0.0 --strictPort"]

FROM dependencies AS source

COPY . .

FROM source AS test

RUN npm test

FROM test AS build

RUN npm run app:build

FROM nginxinc/nginx-unprivileged:alpine-slim@sha256:a8cb0f33d51fa107c96fd2bd3a71aaf564ec131e9d2bdf8700944f0ed8b170d7 AS runtime

LABEL org.opencontainers.image.source="https://github.com/peteforge/ps2savemanager"
LABEL org.opencontainers.image.description="Browser-based PS2 save file manager"
LABEL org.opencontainers.image.licenses="MIT"

# Apply current Alpine fixes even when the pinned base has not been rebuilt.
USER root
RUN apk upgrade --no-cache

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=755 docker/start-ps2-save-manager.sh /usr/local/bin/start-ps2-save-manager
COPY --from=build /workspace/packages/app/dist /usr/share/nginx/html

USER 101:101
EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --quiet --output-document=/dev/null http://127.0.0.1:8080/healthz || exit 1

CMD ["/usr/local/bin/start-ps2-save-manager"]
