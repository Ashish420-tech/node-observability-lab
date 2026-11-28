FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY instrumentation ./instrumentation
COPY services/product-service ./services/product-service
RUN npm install --include=dev
RUN npm run build --workspace=instrumentation && npm run build --workspace=product-service
FROM node:24-alpine
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/services/product-service/dist ./dist
COPY --from=build --chown=app:app /app/services/product-service/package.json ./package.json
COPY --from=build --chown=app:app /app/instrumentation/dist ./node_modules/@node-observability/instrumentation/dist
COPY --from=build --chown=app:app /app/instrumentation/package.json ./node_modules/@node-observability/instrumentation/package.json
USER app
EXPOSE 3103
CMD ["node","dist/index.js"]
