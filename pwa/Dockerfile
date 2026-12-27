FROM node:22-alpine AS builder
WORKDIR /app/pwa
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app/pwa
COPY --from=builder /app/pwa/dist ./dist
COPY --from=builder /app/pwa/server ./server
COPY --from=builder /app/pwa/calendar.js /app/pwa/data.js /app/pwa/grades.js /app/pwa/import.js /app/pwa/pickup.js /app/pwa/package.json ./
ENV HOST=0.0.0.0
ENV PORT=4173
ENV NISHI_DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 4173
CMD ["node", "server/index.mjs"]
