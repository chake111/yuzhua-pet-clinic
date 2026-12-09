FROM node:22-alpine AS build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ARG VITE_DEMO_PASSWORD=""
ENV VITE_DEMO_PASSWORD=$VITE_DEMO_PASSWORD
RUN npm run build
# 只发布落地页和素材；说明与核对截图不进镜像，且在构建期统一预生成 .gz
COPY deploy/demo/index.html /src/demo-stage/index.html
COPY deploy/demo/agent-assets/ /src/demo-stage/agent-assets/
RUN node tools/postbuild-assets.mjs --gzip-only /src/demo-stage

FROM nginx:1.28-alpine
# 基础 tag 只锁大版本，补丁 revision 会落后于 Alpine 仓库；构建期统一升级以消掉有补丁的 CRITICAL
# 官方镜像把 nginx 版本钉在 /etc/apk/world，不清钉 apk upgrade 不会跟着 Alpine 升到修复 revision
# pid 路径随包版本会变（/var/run 或 /run），整行替换并断言命中，避免 sed 静默不生效
RUN sed -i 's,^nginx=.*,nginx,' /etc/apk/world \
 && grep -qx 'nginx' /etc/apk/world \
 && apk upgrade --no-cache \
 && test "$(apk version -t "$(apk info -v nginx | sed 's/^nginx-//')" 1.28.3-r8)" != '<' \
 && sed -i 's,^pid.*,pid /tmp/nginx.pid;,' /etc/nginx/nginx.conf \
 && grep -q '^pid /tmp/nginx.pid;$' /etc/nginx/nginx.conf \
 && chown -R nginx:nginx /var/cache/nginx /var/log/nginx
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/nginx/snippets/ /etc/nginx/snippets/
COPY --from=build /src/dist /usr/share/nginx/html
COPY --from=build /src/demo-stage/ /usr/share/nginx/html/demo/
# 非 root 不能绑特权端口，容器内改听 8080，宿主机映射仍为 8088
USER nginx
# 以非 root 真起一次并探活：pid 写权限、端口与 healthz 有问题就在构建阶段失败，而不是运行时才发现
RUN nginx \
 && for attempt in 1 2 3; do wget -q -O /dev/null http://127.0.0.1:8080/healthz && break; sleep 1; done \
 && wget -q -O /dev/null http://127.0.0.1:8080/healthz \
 && nginx -s quit \
 && rm -f /tmp/nginx.pid
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
