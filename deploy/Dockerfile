ARG NGINX_IMAGE=ghcr.io/nginx/nginx-unprivileged@sha256:4f7828b409cd90325e60ba1cd4e08ecc59e93412286062d121bddea1c024b58f
FROM ${NGINX_IMAGE}

COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY dist/ /usr/share/nginx/html/casefolk/
