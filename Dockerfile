# syntax=docker/dockerfile:1
# LocalForge 多阶段镜像：node 22 构建（prebuild 会联网拉 WASM 内核与数据快照）→ nginx 静态托管。
FROM node:22-alpine AS build
WORKDIR /app

# pnpm 10（仓库 pnpm-workspace.yaml 使用 pnpm 10 的 allowBuilds 字段）
RUN npm install -g pnpm@10

# 依赖层单独缓存：仅 lockfile / workspace 变化时重装
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# 源码与静态资源
COPY . .

# prebuild（prepare-data.mjs）会联网拉取 ffmpeg / tesseract / libarchive / pdfjs 内核与词典快照，
# 需要构建机可访问外网；产出 dist/（含静态 SEO 页、sw 壳清单与全部 WASM 内核）
RUN pnpm build

FROM nginx:1.27-alpine
# 自带响应头（COOP/COEP/CSP）、wasm MIME、SPA fallback 与缓存策略
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ >/dev/null 2>&1 || exit 1
