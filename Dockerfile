# 慢信正式版映像檔：一個映像檔，兩種用法
#   API（含前端網頁）：node dist/server.mjs   ← 預設
#   排程 worker：       node dist/worker.mjs
#   資料庫遷移：         node dist/migrate.mjs  ← Kubernetes 的 initContainer 用
#
# 建置：docker build -t manxin:<版本> .

# ---------- 建置 ----------
FROM node:24-bookworm-slim AS build
WORKDIR /src
# 先只複製 package.json，依賴沒變時可以用快取
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/engine/package.json packages/engine/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api
COPY apps/web apps/web
RUN npm run build -w @manxin/web && npm run build -w @manxin/api
# JS、CSS 各另存一份 .br 與 .gz（原檔留著），對外通道慢，壓縮後約剩四分之一
RUN node -e 'const fs=require("fs"),z=require("zlib"),d="apps/web/dist/assets/";for(const f of fs.readdirSync(d).filter(f=>/\.(js|css)$/.test(f))){const b=fs.readFileSync(d+f);fs.writeFileSync(d+f+".br",z.brotliCompressSync(b));fs.writeFileSync(d+f+".gz",z.gzipSync(b,{level:9}))}'

# ---------- 手繪圖另存 WebP ----------
# 100 KB 以上的 PNG 各轉一份 <檔名>.png.webp（原圖留著），後端看瀏覽器收不收得下再給哪一份；沒有比較小就不留
FROM debian:bookworm-slim AS art
RUN apt-get update && apt-get install -y --no-install-recommends webp && rm -rf /var/lib/apt/lists/*
COPY apps/web/public/newart /art
RUN find /art -name '*.png' -size +100k -print0 | xargs -0 -P 4 -I{} sh -c 'cwebp -quiet -q 90 -alpha_q 100 "$1" -o "$1.webp" && [ "$(stat -c%s "$1.webp")" -lt "$(stat -c%s "$1")" ] || rm -f "$1.webp"' _ {} \
  && find /art -type f ! -name '*.webp' -delete

# ---------- 執行 ----------
# API、worker、遷移都已打包成單一檔案，執行時不需要 node_modules
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=8080 \
    MIGRATIONS_DIR=/app/drizzle \
    WEB_DIR=/app/web \
    TZ=Asia/Taipei
WORKDIR /app
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/drizzle ./drizzle
COPY --from=build /src/apps/web/dist ./web
COPY --from=art /art ./web/newart
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist/server.mjs"]
