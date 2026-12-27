# 部署：Docker 与 NAS

LocalForge 是完全前端静态的 PWA：没有后端、没有数据库，所有内核（ffmpeg / tesseract / libarchive / pdfjs / qpdf）与词典快照都随镜像内置。适合放到 NAS 或内网服务器长期使用，断网也能跑。

## 镜像

- 入口：`ghcr.io/<owner>/<repo>:latest`（打 `v*` tag 会自动构建 amd64 + arm64 双架构镜像，也可在 Actions 页手动触发）
- 基础：`node:22-alpine` 构建 → `nginx:1.27-alpine` 运行
- 端口：容器 `80`
- 构建需联网：`prebuild`（`scripts/prepare-data.mjs`）会拉取约 180 MB 的 WASM 内核与数据快照
- 体积基线：约 250 MB（若超过 350 MB，检查是否把 `tests/`、`.git` 带进镜像）

## 快速开始

```bash
docker build -t localforge:local .
docker run --rm -p 18080:80 localforge:local
# 打开 http://127.0.0.1:18080/
```

或直接用 GHCR 镜像 + compose：

```bash
docker compose up -d
# 默认映射 8080 → 80，可在 docker-compose.yml 里改端口
```

## 响应头与 MIME（镜像已内置，勿删）

nginx 不会读 `public/_headers` / `vercel.json` / `netlify.toml`，因此 `docker/nginx.conf` 必须显式下发：

| 头 | 作用 |
|---|---|
| `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` | 启用 `SharedArrayBuffer`，ffmpeg 多线程内核与 libarchive 的前提 |
| `Content-Security-Policy`（与三份部署头完全一致） | 限制脚本/连接来源；`'wasm-unsafe-eval'` 允许 WASM 实例化，`worker-src blob:` 允许 pdf.js/ffmpeg 的 blob worker |
| `X-Content-Type-Options: nosniff` | 防 MIME 嗅探 |
| wasm MIME `application/wasm` | 缺失会导致 WASM 流式编译报错 |

验收：

```bash
curl -sI http://127.0.0.1:18080/ | grep -iE "cross-origin|content-security|x-content-type"
curl -sI http://127.0.0.1:18080/qpdf/qpdf.wasm | grep -i content-type   # 应为 application/wasm
curl -s http://127.0.0.1:18080/pdf | head -3                            # 应返回 index.html（SPA fallback）
```

## 离线验收

镜像内置全部内核，用 `--network none` 启动即可验证「真离线」：

```bash
docker run --rm --network none -p 18080:80 localforge:local
```

首页、ZIP 压缩、PDF 工具应全部可用；ffmpeg 多线程转码成功即说明 `SharedArrayBuffer` 生效。

## 反向代理与 HTTPS

- PWA / Service Worker 需要安全上下文（HTTPS 或 localhost）；NAS 上请用反向代理加 TLS。
- 代理需透传上面四个响应头（尤其 COOP/COEP），不要改写或丢弃。
- WebSocket 无需特殊配置（本项目无后端；P2P 分享用 WebRTC 直连，可选 STUN）。

## 飞牛 fnOS / 群晖 DSM 导入镜像

1. 在 NAS 的「镜像 / 注册表」里拉取 `ghcr.io/<owner>/<repo>:latest`（或本地 `docker save` 后导入 tar）。
2. 新建容器：选择该镜像，端口映射「本地 8080 → 容器 80」，无需挂载卷与环境变量。
3. 用 NAS 自带反向代理指向 `http://<NAS 内网 IP>:8080` 并开启 HTTPS，即可安装为 PWA。

## 更新

- 关注 GHCR 镜像 tag / Release 页；升级只需 `docker pull` 新镜像后重建容器，本地无状态需要迁移。
- 静态内核随镜像更新，Service Worker 的壳缓存签名随构建变化会自动轮换，无需手动清缓存。
