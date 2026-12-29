// M2/A3 表格互转内核单测：xlsx 只读、CSV/TSV 解析与写出、JSON 互转、边界拒绝。
import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import {
  parseXlsx, parseDelimited, toDelimited, sniffDelimiter, rowsToJson, jsonToRows,
} from '../../src/lib/table.js'

function makeXlsx(extra = {}) {
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
    'xl/workbook.xml': '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      '<sheet name="数据 &amp; 汇总" sheetId="1" r:id="rId1"/><sheet name="Second" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships>' +
      '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>姓名</t></si><si><r><t>年</t></r><r><t>龄</t></r></si>' +
      '<si><t>备注</t></si><si><rPh><t>读音</t></rPh><t>标注</t></si></sst>',
    'xl/styles.xml': '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
      '<row r="2"><c r="A2" t="inlineStr"><is><t>张三 &amp; 李四</t></is></c><c r="B2"><v>30</v></c><c r="C2" t="b"><v>1</v></c></row>' +
      '<row r="4"><c r="B4" s="1"><v>45292</v></c><c r="D4" t="e"><v>#DIV/0!</v></c><c r="E4" t="s"><v>3</v></c></row>' +
      '</sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>formula</v></c></row></sheetData></worksheet>',
    ...extra,
  }
  const map = {}
  for (const [k, v] of Object.entries(files)) map[k] = strToU8(v)
  return zipSync(map)
}

test('parseXlsx：多 sheet、共享串（含富文本与注音剔除）、内联串、数字、布尔、日期、错误值、跳列与空行', () => {
  const { sheets } = parseXlsx(makeXlsx())
  assert.equal(sheets.length, 2)
  assert.equal(sheets[0].name, '数据 & 汇总')
  assert.equal(sheets[1].name, 'Second')
  const rows = sheets[0].rows
  assert.deepEqual(rows[0], ['姓名', '年龄', '备注'])
  assert.deepEqual(rows[1], ['张三 & 李四', '30', 'TRUE'])
  assert.deepEqual(rows[2], [], '第 3 行缺失应补空行')
  assert.deepEqual(rows[3], ['', '2024-01-01', '', '#DIV/0!', '标注'])
  assert.deepEqual(sheets[1].rows, [['formula']], '绝对路径 Target 也应能解析')
})

test('parseXlsx：拒绝非 xlsx 与缺少 workbook 的 zip', () => {
  assert.throws(() => parseXlsx(strToU8('not a zip')), (e) => e.code === 'tableBadXlsx')
  const zip = zipSync({ 'foo.txt': strToU8('x') })
  assert.throws(() => parseXlsx(zip), (e) => e.code === 'tableBadXlsx')
})

test('sniffDelimiter 与 parseDelimited：逗号/分号/制表符、引号转义、引号内换行、BOM、CRLF', () => {
  assert.equal(sniffDelimiter('a,b,c\n1,2,3'), ',')
  assert.equal(sniffDelimiter('a;b;c\n1;2;3'), ';')
  assert.equal(sniffDelimiter('a\tb\tc'), '\t')
  const rows = parseDelimited('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n3,4\r\n')
  assert.deepEqual(rows, [['a', 'b'], ['x, "y"\nz', '2'], ['3', '4']])
  assert.deepEqual(parseDelimited('a;b\n1;2'), [['a', 'b'], ['1', '2']], '自动嗅探分号')
  assert.deepEqual(parseDelimited(''), [])
})

test('toDelimited：含分隔符/引号/换行的单元格加引号并转义，可与 parseDelimited 往返', () => {
  const rows = [['姓名', '备注'], ['张三', 'a,b'], ['李四', '含"引号"'], ['王五', '两行\n文本']]
  const csv = toDelimited(rows, ',')
  assert.ok(csv.endsWith('\r\n'))
  assert.deepEqual(parseDelimited(csv, ','), rows)
  assert.deepEqual(parseDelimited(toDelimited(rows, '\t'), '\t'), rows)
})

test('rowsToJson：表头转键、空表头补 column_N、重复表头去重、跳过空行', () => {
  const rows = [['name', '', 'name', 'note'], ['张三', '1', 'A', ''], ['', '', '', ''], ['李四', '2', 'B', 'x']]
  const arr = JSON.parse(rowsToJson(rows))
  assert.equal(arr.length, 2)
  assert.equal(arr[0].name, '张三')
  assert.equal(arr[0].column_2, '1')
  assert.equal(arr[0].name_, 'A', '重复表头应去重为 name_')
  assert.equal(arr[1].note, 'x')
})

test('jsonToRows：对象数组取键并集；二维数组直通；非法输入报错', () => {
  const rows = jsonToRows('[{"a":1,"b":"x"},{"b":"y","c":{ "k": 1 }}]')
  assert.deepEqual(rows[0], ['a', 'b', 'c'])
  assert.deepEqual(rows[1], ['1', 'x', ''])
  assert.deepEqual(rows[2], ['', 'y', '{"k":1}'])
  assert.deepEqual(jsonToRows('[[1,2],[3,4]]'), [['1', '2'], ['3', '4']])
  assert.throws(() => jsonToRows('{bad'), (e) => e.code === 'tableBadJson')
  assert.throws(() => jsonToRows('{"a":1}'), (e) => e.code === 'tableBadJson')
  assert.throws(() => jsonToRows('[1,2]'), (e) => e.code === 'tableBadJson')
})
