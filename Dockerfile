FROM node:20-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install
COPY frontend ./
RUN npm run build

FROM node:20-alpine AS backend
WORKDIR /app
COPY backend/package.json backend/package-lock.json* ./backend/
RUN cd backend && npm install --omit=dev
COPY backend ./backend
COPY --from=frontend /app/frontend/dist ./public
ENV NODE_ENV=production
ENV STATIC_DIR=/app/public
EXPOSE 8080
CMD ["node", "backend/src/server.js"]
