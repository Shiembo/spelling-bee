# syntax=docker/dockerfile:1

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.server.json tsconfig.client.json vite.config.ts index.html tv.html ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY data ./data
RUN addgroup -S hearthbee && adduser -S hearthbee -G hearthbee
USER hearthbee
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "const p=process.env.PORT||3000; Promise.any(['http://127.0.0.1:'+p+'/healthz','http://[::1]:'+p+'/healthz'].map(u=>fetch(u).then(r=>{if(!r.ok) throw new Error('bad')}))).then(()=>process.exit(0)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]
