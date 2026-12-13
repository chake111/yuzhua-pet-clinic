FROM node:22.23.2-alpine
WORKDIR /srv
RUN mkdir -p /data && chown node:node /data
COPY --chown=node:node gateway.mjs checkout.mjs ./
USER node
EXPOSE 8090
HEALTHCHECK --interval=15s --timeout=5s --retries=8 \
  CMD wget -q -O /dev/null http://127.0.0.1:8090/healthz || exit 1
CMD ["node","gateway.mjs"]
