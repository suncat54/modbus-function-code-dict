/*
 * 大白话说明：这是工具的自动检查脚本，不是启动文件。
 * 它拿规范中的已知答案和各种正常、错误输入，检查 mapper.js 有没有翻译错。
 * 使用方法：安装了 Node.js 后，在此文件夹执行 node --test test-mapper.cjs。
 * 普通使用无需 Node.js，也无需运行本文件，直接双击 index.html 即可。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const mapper = require('./mapper.js');

// 期望值独立列出，不从被测字典反向生成，才能抓住“字典本身写错”的问题。
const EXPECTED_NAMES = new Map([
  [1, 'Read Coils'], [2, 'Read Discrete Inputs'], [3, 'Read Holding Registers'],
  [4, 'Read Input Registers'], [5, 'Write Single Coil'], [6, 'Write Single Register'],
  [7, 'Read Exception Status'], [8, 'Diagnostics'], [11, 'Get Comm Event Counter'],
  [12, 'Get Comm Event Log'], [15, 'Write Multiple Coils'], [16, 'Write Multiple Registers'],
  [17, 'Report Server ID'], [20, 'Read File Record'], [21, 'Write File Record'],
  [22, 'Mask Write Register'], [23, 'Read/Write Multiple Registers'], [24, 'Read FIFO Queue'],
  [43, 'Encapsulated Interface Transport']
]);

test('19 个公共基础功能码与独立期望名称一致，且没有重复项', () => {
  assert.equal(mapper.FUNCTIONS.length, EXPECTED_NAMES.size);
  assert.equal(new Set(mapper.FUNCTIONS.map(entry => entry.code)).size, EXPECTED_NAMES.size);
  for (const [code, name] of EXPECTED_NAMES) {
    const result = mapper.lookupCode(code);
    assert.equal(result.name, name);
    assert.equal(result.status, 'known');
    assert.equal(result.isException, false);
    assert.ok(result.chinese.length > 0);
  }
});

test('十进制与十六进制严格解析，保留原始输入并展示八位二进制', () => {
  for (const value of [3, '3', '03', '003', ' 3 ', '0x03', '0X03']) {
    assert.equal(mapper.lookupCode(value).name, 'Read Holding Registers');
  }
  assert.equal(mapper.lookupCode('10').code, 10);
  assert.equal(mapper.lookupCode('0x10').code, 16);
  assert.equal(mapper.lookupCode('0xff').hex, '0xFF');
  assert.equal(mapper.parseCode('0x03').binary, '00000011');
  assert.equal(mapper.parseCode('0x03').radix, 16);
  assert.equal(mapper.parseCode('03').radix, 10);
});

test('拒绝空值、小数、负数、科学计数法、半截数字和隐式类型转换', () => {
  const invalid = ['', ' ', '3abc', '3.0', '1e2', '0b11', 'FF', '0x', '+3', '-3', '3/14', 3.5, -1, 0, '0x00', 256, '0x100', Infinity, NaN, null, undefined, true, [], {}, '999999999999999999999'];
  for (const value of invalid) assert.throws(() => mapper.lookupCode(value), Error);
  assert.throws(() => mapper.lookupCode('0x80'), /无效功能码 0/);
});

test('异常响应还原原功能，不能从功能码凭空推断异常原因', () => {
  const result = mapper.lookupCode('0x83');
  assert.equal(result.isException, true);
  assert.equal(result.baseCode, 3);
  assert.equal(result.name, 'Read Holding Registers');
  assert.match(mapper.toPlainText(mapper.translateText('0x83')), /异常码字节/);
  assert.equal(mapper.lookupCode(7).isException, false);
});

test('43 必须结合 MEI 类型才能映射到读取设备标识，14 本身是保留码', () => {
  assert.equal(mapper.lookupCode(43).name, 'Encapsulated Interface Transport');
  assert.equal(mapper.lookupCode(43, { meiType: 14 }).name, 'Read Device Identification');
  assert.equal(mapper.lookupCode(43, { meiType: 13 }).name, 'CANopen General Reference');
  assert.equal(mapper.lookupCode(14).status, 'reserved');
  assert.throws(() => mapper.lookupCode(43, { meiType: 99 }), /MEI/);
  assert.equal(mapper.lookupCode('0xAB', { meiType: 14 }).meiType, null);
  assert.equal(mapper.lookupCode('0xAB', { meiType: 14 }).name, 'Encapsulated Interface Transport');
});

test('用户自定义区间含两端边界，相邻码不被误判', () => {
  for (const code of [65, 72, 100, 110]) assert.equal(mapper.lookupCode(code).status, 'custom');
  for (const code of [64, 73, 99, 111]) assert.notEqual(mapper.lookupCode(code).status, 'custom');
  for (const code of [9, 10, 13, 14, 41, 42, 90, 91, 125, 126, 127]) assert.equal(mapper.lookupCode(code).status, 'reserved');
  assert.equal(mapper.lookupCode(25).status, 'unassigned');
});

test('串行链路专用功能不会被标成通用功能', () => {
  for (const code of [7, 8, 11, 12, 17]) assert.equal(mapper.lookupCode(code).transport, '仅串行链路');
  for (const code of [1, 3, 16, 43]) assert.equal(mapper.lookupCode(code).transport, '通用应用层');
});

test('批量保留原顺序和重复值，支持中文分隔符，并单独报告错误项', () => {
  const rows = mapper.translateText('3，0x06；16\n0x83、3 abc\t4');
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.filter(row => row.ok).map(row => row.result.code), [3, 6, 16, 131, 3, 4]);
  assert.equal(rows[5].input, 'abc');
  assert.equal(rows[5].ok, false);
  assert.equal(mapper.translateText(' , ; ， ')[0].ok, false);
});

test('批量限制明确报错，不会静默截断，100 项上限可正常使用', () => {
  assert.equal(mapper.translateText(Array(100).fill('3').join(',')).length, 100);
  const oversized = mapper.translateText(Array(101).fill('3').join(','));
  assert.equal(oversized.length, 1);
  assert.match(oversized[0].error, /100/);
  assert.match(mapper.translateText('3'.repeat(4097))[0].error, /4096/);
  assert.equal(mapper.translateText(3)[0].ok, false);
});

test('搜索支持中文、英文、旧称及精确的十进制和十六进制码', () => {
  assert.deepEqual(mapper.searchDictionary('3').map(entry => entry.code), [3]);
  assert.deepEqual(mapper.searchDictionary('03').map(entry => entry.code), [3]);
  assert.deepEqual(mapper.searchDictionary('0X03').map(entry => entry.code), [3]);
  assert.ok(mapper.searchDictionary('保持').some(entry => entry.code === 3));
  assert.ok(mapper.searchDictionary('HOLDING').some(entry => entry.code === 3));
  assert.deepEqual(mapper.searchDictionary('Report Slave ID').map(entry => entry.code), [17]);
  assert.equal(mapper.searchDictionary('不存在的名称').length, 0);
  assert.equal(mapper.searchDictionary('3', 'write').length, 0);
  assert.equal(mapper.searchDictionary('', 'read').length, 6);
  assert.equal(mapper.searchDictionary('', 'write').length, 7);
});

test('导出纯文本保留 MEI、异常响应、错误项与中文，不含排版标签', () => {
  const text = mapper.toPlainText(mapper.translateText('43, 0x83, nope', { meiType: 14 }));
  assert.match(text, /Read Device Identification/);
  assert.match(text, /MEI 类型：14/);
  assert.match(text, /原请求功能码：3/);
  assert.match(text, /nope → 输入错误/);
  assert.doesNotMatch(text, /<article|<div/);
});

test('穷举全部字节，除了 0x80 外都能分类，异常响应对应正确基础功能', () => {
  for (let code = 1; code <= 255; code += 1) {
    if (code === 128) continue;
    const result = mapper.lookupCode(code);
    assert.equal(result.code, code);
    assert.equal(result.binary.length, 8);
    assert.equal(Number(result.hex), code);
    if (code > 128) {
      const base = mapper.lookupCode(code - 128);
      assert.equal(result.baseCode, code - 128);
      assert.equal(result.name, base.name);
      assert.equal(result.status, base.status);
      assert.equal(result.isException, true);
    }
  }
});

test('共享字典和返回结果不可被意外修改', () => {
  assert.ok(Object.isFrozen(mapper.FUNCTIONS));
  assert.ok(Object.isFrozen(mapper.FUNCTIONS[0]));
  assert.ok(Object.isFrozen(mapper.lookupCode(3)));
  assert.throws(() => { mapper.FUNCTIONS[0].name = 'changed'; }, TypeError);
  assert.equal(mapper.lookupCode(1).name, 'Read Coils');
});
