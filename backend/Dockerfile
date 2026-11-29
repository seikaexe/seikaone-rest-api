# Build context: root repo (lihat docker-compose.yml)
FROM node:26-alpine AS build
WORKDIR /app
COPY backend/package.json ./backend/package.json
RUN cd backend && npm install
COPY backend ./backend
RUN cd backend && npm run build

FROM node:26-alpine
WORKDIR /app
COPY shared ./shared
COPY backend/package.json ./backend/package.json
RUN cd backend && npm install --omit=dev
COPY --from=build /app/backend/dist ./backend/dist
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
RUN mkdir -p /data && chown node:node /data
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "backend/dist/server.js"]
