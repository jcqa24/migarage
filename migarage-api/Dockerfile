FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3006 \
    SERVIR_FRONTEND=true \
    TRUST_PROXY=1

WORKDIR /app

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --chown=node:node src ./src
COPY --chown=node:node BD ./BD
COPY --chown=node:node public ./public

USER node
EXPOSE 3006
CMD ["npm", "start"]
