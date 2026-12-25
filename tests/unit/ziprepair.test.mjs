// ZIP 雕刻修复：扫描本地文件头、绕过损坏中央目录、CRC 校验
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, unzipSync, strToU8 } from 'fflate'
import { carveZip, looksLikeZip, crc32 } from '../../src/lib/ziprepair.js'

const text = (s) => strToU8(s)
const dec = (u8) => new TextDecoder().decode(u8)

const makeZip = () =>
  zipSync({
    'a.txt': text('hello carving'),
    'sub/b.txt': text('second entry '.repeat(50)),
    'empty.bin': new Uint8Array(0),
  })

test('crc32 标准向量正确', () => {
  assert.equal(crc32(text('123456789')), 0xcbf43926)
  assert.equal(crc32(new Uint8Array(0)), 0)
})

test('中央目录与 EOCD 被截断仍能雕刻出全部条目且内容一致', () => {
  const zip = makeZip()
  // 找到中央目录起点，截掉它和 EOCD（模拟磁盘末端丢失）
  let cut = zip.length
  for (let i = 0; i + 4 <= zip.length; i++) {
    if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 0x01 && zip[i + 3] === 0x02) {
      cut = i
      break
    }
  }
  const broken = zip.slice(0, cut)
  assert.ok(looksLikeZip(broken))
  const { entries } = carveZip(broken)
  const names = entries.map((e) => e.name).sort()
  assert.deepEqual(names, ['a.txt', 'empty.bin', 'sub/b.txt'])
  for (const e of entries) {
    assert.equal(e.crcOk, true, `${e.name} 应通过 CRC 校验`)
    const original = unzipSync(zip)[e.name]
    assert.deepEqual(Array.from(e.data), Array.from(original), `${e.name} 字节一致`)
  }
})

test('前面有垃圾前缀字节也能定位并恢复（自解压头/磁盘坏块场景）', () => {
  const zip = makeZip()
  const junk = new Uint8Array(1340)
  for (let i = 0; i < junk.length; i++) junk[i] = (i * 37) & 0xff
  // 避免垃圾里拼出 PK 签名影响定位
  junk[100] = 0
  junk[101] = 0
  junk[102] = 0
  junk[103] = 0
  const wrapped = new Uint8Array(junk.length + zip.length)
  wrapped.set(junk, 0)
  wrapped.set(zip, junk.length)
  const { entries } = carveZip(wrapped)
  assert.deepEqual(entries.map((e) => e.name).sort(), ['a.txt', 'empty.bin', 'sub/b.txt'])
  assert.ok(entries.every((e) => e.crcOk))
})

test('数据被破坏的条目不会伪装成完好（CRC 失败或解压失败）', () => {
  const zip = makeZip()
  // 破坏第二个条目（sub/b.txt）的压缩数据中部：复制一份后改写字节
  const broken = zip.slice()
  let target = -1
  for (let i = 0; i + 4 <= broken.length; i++) {
    if (broken[i] === 0x50 && broken[i + 1] === 0x4b && broken[i + 2] === 0x03 && broken[i + 3] === 0x04) {
      target += 1
      if (target === 1) {
        // 跳过名字，找数据区起点后破坏
        const nameLen = broken[i + 26] | (broken[i + 27] << 8)
        const extraLen = broken[i + 28] | (broken[i + 29] << 8)
        const p = i + 30 + nameLen + extraLen + 5
        for (let k = 0; k < 24; k++) broken[p + k] ^= 0xff
        break
      }
    }
  }
  const { entries, skipped } = carveZip(broken)
  const bad = entries.find((e) => e.name === 'sub/b.txt')
  if (bad) assert.equal(bad.crcOk, false, 'CRC 必须暴露损坏')
  assert.ok(skipped >= 0)
  // 完好的第一条不受影响
  const ok = entries.find((e) => e.name === 'a.txt')
  assert.ok(ok && ok.crcOk && dec(ok.data) === 'hello carving')
})

test('路径穿越与绝对路径被规范化，不逃逸到上级目录', () => {
  const zip = zipSync({ 'ok.txt': text('ok') })
  // 手工构造一个名字为 ../../evil.txt 的本地头条目（store）
  const name = text('../../evil.txt')
  const data = text('pwn')
  const h = new Uint8Array(30 + name.length + data.length)
  h[0] = 0x50; h[1] = 0x4b; h[2] = 0x03; h[3] = 0x04
  h[4] = 20; h[5] = 0
  h[8] = 0; h[9] = 0 // store
  const crc = crc32(data)
  h[14] = crc & 0xff; h[15] = (crc >>> 8) & 0xff; h[16] = (crc >>> 16) & 0xff; h[17] = (crc >>> 24) & 0xff
  h[18] = data.length; h[19] = 0; h[20] = 0; h[21] = 0
  h[22] = data.length; h[23] = 0; h[24] = 0; h[25] = 0
  h[26] = name.length; h[27] = 0
  h.set(name, 30)
  h.set(data, 30 + name.length)
  const { entries } = carveZip(h)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].name, 'evil.txt')
  assert.ok(!entries[0].name.includes('..'))
  assert.equal(dec(entries[0].data), 'pwn')
  assert.equal(entries[0].crcOk, true)
  // 普通正常 zip 也可作为对照
  assert.equal(carveZip(zip).entries[0].name, 'ok.txt')
})
