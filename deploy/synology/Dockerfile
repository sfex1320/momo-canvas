ARG BASE_IMAGE=node:24-slim
FROM ${BASE_IMAGE}

WORKDIR /opt/momo
ENV NODE_ENV=production \
    PORT=5096 \
    MOMO_DATA_DIR=/data \
    MOMO_STATIC_DIR=/opt/momo/dist

# 从仓库根构建，只复制运行时文件和已构建的线上前端。
COPY apps/nas-server/ ./apps/nas-server/
COPY config/mirrors.default.json ./config/mirrors.default.json
COPY dist/ ./dist/
RUN test -s dist/index.html && test -f apps/nas-server/server.mjs \
    && node --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; new DatabaseSync(':memory:').close()" \
    && mkdir -p /data/db /data/storage /data/mirrors && chown -R 1000:1000 /data

USER 1000:1000
EXPOSE 5096
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=4 \
  CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/api/health',{signal:AbortSignal.timeout(3500)}).then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"]
CMD ["node","apps/nas-server/server.mjs"]
