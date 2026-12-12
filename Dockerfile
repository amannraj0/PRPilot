# PR Pilot API + worker image (docker compose up).
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ripgrep ca-certificates docker.io && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:web
ENV PORT=8787
EXPOSE 8787
CMD ["npx", "tsx", "src/server/local.ts"]
