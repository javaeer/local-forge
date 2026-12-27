// qpdf (WASM) 封装 —— PDF 解密 / 去权限锁 / 已知密码解密。
//
// qpdf 以 Apache-2.0 许可分发（见 public/qpdf/LICENSE），编译为 WASM 后随站点静态托管
// （public/qpdf/），只在真正处理 PDF 时按需动态加载（约 1.3MB），不影响首屏。
// 能力：任意 PDF 加密（RC4 / AES-128 / AES-256）的 --decrypt，空用户密码即「权限锁」。
//
// 隐私铁律：文件只写入 emscripten 的内存文件系统（MEMFS），零网络外发。

let modulePromise = null
let queue = Promise.resolve()

async function loadQpdf() {
  if (!modulePromise) {
    modulePromise = (async () => {
      const url = new URL('/qpdf/qpdf.mjs', location.origin).href
      const mod = await import(/* @vite-ignore */ url)
      const factory = mod.default || mod
      // 该构建在初始化时把 console.log/warn 绑定为输出函数（忽略 print/printErr 选项），
      // 初始化期间临时静音，避免 qpdf 提示/USAGE 污染控制台。
      const origLog = console.log
      const origWarn = console.warn
      console.log = () => {}
      console.warn = () => {}
      try {
        return await factory({
          noInitialRun: true,
          locateFile: (p) => '/qpdf/' + p,
        })
      } finally {
        console.log = origLog
        console.warn = origWarn
      }
    })().catch((e) => {
      modulePromise = null
      throw e
    })
  }
  return modulePromise
}

function errCode(code, detail) {
  const e = new Error(code)
  e.code = code
  if (detail) e.detail = detail
  return e
}

// qpdf 的 CLI 是同步调用且共享一个 MEMFS，串行排队避免并发覆盖 /in.pdf。
function serialized(fn) {
  const run = queue.then(fn, fn)
  queue = run.then(() => {}, () => {})
  return run
}

/**
 * 用 qpdf --decrypt 解密一份 PDF。
 * @param {Uint8Array} bytes
 * @param {string} password 打开密码；权限锁（空用户密码）传 ''
 * @returns {Promise<Uint8Array>} 无加密副本
 */
export async function qpdfDecrypt(bytes, password = '') {
  return serialized(async () => {
    const m = await loadQpdf()
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
    try { m.FS.unlink('/in.pdf') } catch { /* 忽略 */ }
    try { m.FS.unlink('/out.pdf') } catch { /* 忽略 */ }
    m.FS.writeFile('/in.pdf', data)
    let ret
    try {
      ret = m.callMain(['--decrypt', '--password=' + String(password ?? ''), '/in.pdf', '/out.pdf'])
    } catch (e) {
      // emscripten 在部分退出路径会抛 ExitStatus
      ret = (e && typeof e.status === 'number') ? e.status : 2
    }
    // 该 emscripten 构建把 stderr 直接绑定到 console.warn（无法接管），
    // 而 qpdf 对密码错误统一返回退出码 2 —— 在加密 PDF 场景下按密码错误处理。
    if (ret !== 0) {
      if (ret === 2) throw errCode('wrongPassword')
      throw errCode('pdfDecryptFailed', 'qpdf exit ' + ret)
    }
    try {
      const out = m.FS.readFile('/out.pdf')
      return new Uint8Array(out)
    } catch {
      throw errCode('pdfDecryptFailed')
    }
  })
}

/**
 * 加密密码策略（纯函数，可单测）：
 * 256 位加密下「用户密码非空 + 所有者密码为空」被 qpdf 视为不安全而拒绝执行，
 * 因此自动补一个 32 位随机所有者密码（用户给了就用用户的）。
 */
export function resolveEncryptPasswords({ user = '', owner = '' } = {}) {
  const u = String(user ?? '')
  const o = String(owner ?? '')
  if (u && !o) {
    const buf = new Uint8Array(16)
    crypto.getRandomValues(buf)
    const hex = [...buf].map((b) => b.toString(16).padStart(2, '0')).join('')
    return { user: u, owner: hex, ownerAuto: true }
  }
  return { user: u, owner: o, ownerAuto: false }
}

// 组装 qpdf --encrypt 参数（纯函数，可单测）。权限语义对齐 qpdf 的三个 flag。
export function buildEncryptArgs({ user = '', owner = '', bits = 256, allowPrint = true, allowModify = false, allowExtract = true } = {}) {
  const pw = resolveEncryptPasswords({ user, owner })
  return [
    '--encrypt', pw.user, pw.owner, String(Number(bits) === 128 ? 128 : 256),
    '--print=' + (allowPrint ? 'full' : 'none'),
    '--modify=' + (allowModify ? 'all' : 'none'),
    '--extract=' + (allowExtract ? 'y' : 'n'),
    '--', '/in.pdf', '/out.pdf',
  ]
}

/**
 * 用 qpdf --encrypt 给 PDF 加密（AES-256 默认，可 128）。
 * @param {Uint8Array} bytes
 * @param {{user?:string, owner?:string, bits?:number, allowPrint?:boolean, allowModify?:boolean, allowExtract?:boolean}} opts
 * @returns {Promise<Uint8Array>}
 */
export async function qpdfEncrypt(bytes, opts = {}) {
  const args = buildEncryptArgs(opts)
  return serialized(async () => {
    const m = await loadQpdf()
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
    try { m.FS.unlink('/in.pdf') } catch { /* 忽略 */ }
    try { m.FS.unlink('/out.pdf') } catch { /* 忽略 */ }
    m.FS.writeFile('/in.pdf', data)
    let ret
    try {
      ret = m.callMain(args)
    } catch (e) {
      ret = (e && typeof e.status === 'number') ? e.status : 2
    }
    if (ret !== 0) {
      if (ret === 2) throw errCode('pdfEncryptFailed', 'input may already be encrypted or password invalid')
      throw errCode('pdfEncryptFailed', 'qpdf exit ' + ret)
    }
    try {
      const out = m.FS.readFile('/out.pdf')
      return new Uint8Array(out)
    } catch {
      throw errCode('pdfEncryptFailed')
    }
  })
}
