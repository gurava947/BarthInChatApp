FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# Public client values only; Vite bakes them into the bundle at build time.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_CHAT_BACKEND=sqlite
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
# Mount a persistent volume here, or chats and uploads are lost with the container.
VOLUME /app/data
EXPOSE 3000
CMD ["npm", "start"]
