// 首页智能拖放 → 目标工序的 SPA 内文件暂存（纯内存、60s 过期、不落盘、不上传）。
let staged = null
let stagedAt = 0
const TTL = 60_000

export function stageFiles(files) {
  if (!files || !files.length) return
  staged = Array.from(files)
  stagedAt = Date.now()
}
export function consumeStagedFiles() {
  if (!staged || Date.now() - stagedAt > TTL) { staged = null; return null }
  const out = staged
  staged = null
  return out
}
export function peekStagedFiles() {
  return staged && Date.now() - stagedAt <= TTL ? staged : null
}
