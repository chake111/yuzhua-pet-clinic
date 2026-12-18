FROM node:22-alpine AS build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
COPY deploy/demo/index.html /src/deploy/demo/index.html
COPY deploy/demo/agent-assets/ /src/deploy/demo/agent-assets/
RUN npm run build

FROM nginx:1.30-alpine
RUN apk upgrade --no-cache \
 && sed -i 's,^pid.*,pid /tmp/nginx.pid;,' /etc/nginx/nginx.conf \
 && grep -q '^pid /tmp/nginx.pid;$' /etc/nginx/nginx.conf \
 && chown -R nginx:nginx /var/cache/nginx /var/log/nginx
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/snippets/ /etc/nginx/snippets/
COPY --from=build /src/frontend/dist /usr/share/nginx/html
USER nginx
RUN nginx \
 && for attempt in 1 2 3; do wget -q -O /dev/null http://127.0.0.1:8080/healthz && break; sleep 1; done \
 && wget -q -O /dev/null http://127.0.0.1:8080/healthz \
 && nginx -s quit \
 && rm -f /tmp/nginx.pid
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
