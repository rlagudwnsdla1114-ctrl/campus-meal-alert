FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY ai-recommendation/package.json ai-recommendation/package-lock.json ./ai-recommendation/
RUN npm --prefix ai-recommendation ci --omit=dev
COPY web ./web
RUN npm run build
COPY server ./server
COPY meal-data ./meal-data
COPY ai-recommendation/src ./ai-recommendation/src

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
COPY --from=build /app /app
EXPOSE 3100
CMD ["node", "--import", "tsx", "server/index.ts"]
