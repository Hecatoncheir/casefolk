ARG NODE_IMAGE=docker.io/library/node@sha256:199238858e367555d672fd76710f86c08a9209bca9d12913053979aa16eb8d3f
FROM ${NODE_IMAGE}

WORKDIR /app
ENV CASEFOLK_HOST=0.0.0.0 PORT=8080 CASEFOLK_PROXY_PORT=8081 CASEFOLK_ORDERS_DIR=/var/lib/casefolk/orders

COPY package.json ./
COPY dist/ ./dist/
COPY scripts/serve.mjs ./scripts/
COPY server/ ./server/
COPY js/product-query.js js/hardware.js js/config.js js/build-files.js js/order-status.js ./js/

USER 101:101
EXPOSE 8080 8081
CMD ["node", "scripts/serve.mjs"]
