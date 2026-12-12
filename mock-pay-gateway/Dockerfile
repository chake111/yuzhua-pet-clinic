FROM node:22.23.2-alpine
WORKDIR /srv
RUN mkdir -p /data && chown node:node /data
COPY --chown=node:node gateway.mjs .
USER node
EXPOSE 8090
CMD ["node","gateway.mjs"]
