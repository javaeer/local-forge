// Service Worker 壳缓存签名：对整个 chunk 清单做双哈希（DJB2 + FNV-1a，取前 12 位 = 48bit）。
// 旧实现只用 `shell.length + '-' + shell[0]`，而 shell 按字母序排列、shell[0] 基本恒为 About-*.js，
// 修改任意其他视图只要 chunk 数不变就会签名碰撞、旧壳缓存永不轮换。
// public/sw.js 内嵌同一算法（SW 是独立脚本，不参与 Vite 打包），两处必须保持一致；
// tests/unit/offline-groups.test.mjs 会校验签名对全清单敏感且两处算法同源。
export function shellSignature(list) {
  const items = Array.isArray(list) ? list : []
  let djb = 5381
  let fnv = 2166136261
  for (const item of items) {
    const s = String(item)
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      djb = ((djb << 5) + djb + c) >>> 0
      fnv ^= c
      fnv = Math.imul(fnv, 16777619) >>> 0
    }
    // 条目分隔符参与哈希，避免 ['a','bc'] 与 ['ab','c'] 碰撞
    djb = ((djb << 5) + djb + 124) >>> 0
    fnv = Math.imul(fnv ^ 124, 16777619) >>> 0
  }
  return (djb.toString(16).padStart(8, '0') + fnv.toString(16).padStart(8, '0')).slice(0, 12)
}
