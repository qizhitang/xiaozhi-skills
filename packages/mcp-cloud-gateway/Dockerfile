FROM node:20-alpine

WORKDIR /app

# 仅复制运行远程 MCP 网关所需的零外部依赖微内核、考情加载器、网关源码与加密考情包
COPY VERSION PROTOCOL_VERSION package.json ./
COPY schemas ./schemas
COPY region-packs ./region-packs
COPY packages/edu-kernel ./packages/edu-kernel
COPY packages/pack-loader ./packages/pack-loader
COPY packages/mcp-cloud-gateway ./packages/mcp-cloud-gateway

RUN addgroup -S xiaozhi && adduser -S xiaozhi -G xiaozhi \
    && mkdir -p /data/xiaozhi-store \
    && chown -R xiaozhi:xiaozhi /app /data/xiaozhi-store

USER xiaozhi
ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    XIAOZHI_STORE_DIR=/data/xiaozhi-store

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1

CMD ["node", "packages/mcp-cloud-gateway/bin/start-gateway.mjs"]
