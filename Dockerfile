FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server server
COPY shared shared
COPY public public
ENV NODE_ENV=production TILEWRIGHT_DATA=/data
USER node
EXPOSE 7443 7080
HEALTHCHECK CMD wget -qO- --no-check-certificate https://127.0.0.1:7443/health || wget -qO- http://127.0.0.1:7080/health
CMD ["node", "server/index.js"]
