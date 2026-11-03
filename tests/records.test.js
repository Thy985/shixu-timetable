/**
 * 记录数据层单测（records.js 纯函数）——零依赖，node --test 运行。
 * 跑法：node --test tests/records.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'records.js'), 'utf8');

function load() {
  const window = {};
  vm.runInNewContext(source, {window, Date, Intl, Math, JSON, String, Number, Map, Set, crypto: undefined}, {filename: 'records.js'});
  return window.ShixuRecords;
}

const R = load();

test('createRecord：内容去空白、自动带时间与默认字段', () => {
  const entry = R.createRecord('  随手记一句  ', {now: 1700000000000});
  assert.equal(entry.content, '随手记一句');
  assert.equal(entry.createdAt, 1700000000000);
  assert.equal(entry.updatedAt, 1700000000000, '新建时 updatedAt 等于 createdAt');
  assert.equal(entry.source, 'manual');
  assert.equal(entry.linkedTaskId, null);
  assert.equal(typeof entry.id, 'string');
  assert.ok(entry.id.length > 0);
});

test('createRecord：空内容返回 null，超长截断到 2000 字', () => {
  assert.equal(R.MAX_LENGTH, 2000, '字数上限为 2000');
  assert.equal(R.createRecord('   '), null);
  assert.equal(R.createRecord(''), null);
  assert.equal(R.createRecord('x'.repeat(2100)).content.length, 2000);
  assert.equal(R.createRecord('x'.repeat(1999)).content.length, 1999, '未超限不截断');
});

test('updateRecord：刷新 updatedAt，保留 createdAt 与来源', () => {
  const list = [{id: 'r1', content: '旧内容', createdAt: 100, updatedAt: 100, source: 'agent', linkedTaskId: 't1'}];
  const next = R.updateRecord(list, 'r1', '新内容', 200);
  assert.equal(next[0].content, '新内容');
  assert.equal(next[0].updatedAt, 200, '编辑后 updatedAt 应刷新');
  assert.equal(next[0].createdAt, 100, 'createdAt 不应变化');
  assert.equal(next[0].source, 'agent');
  assert.equal(next[0].linkedTaskId, 't1');
  assert.equal(list[0].content, '旧内容', '不修改入参');
});

test('updateRecord：空内容视为无效，原样返回', () => {
  const list = [{id: 'r1', content: '内容', createdAt: 1, updatedAt: 1}];
  assert.deepEqual(R.updateRecord(list, 'r1', '   ', 9), list);
});

test('deleteRecord：按 id 删除', () => {
  const list = [{id: 'r1'}, {id: 'r2'}];
  assert.deepEqual(R.deleteRecord(list, 'r2').map(item => item.id), ['r1']);
});

test('normalizeRecords：缺 updatedAt 用 createdAt 兜底，非法来源回落 manual', () => {
  const [item] = R.normalizeRecords([{id: 'r1', content: '内容', createdAt: 5, source: 'bot'}]);
  assert.equal(item.updatedAt, 5);
  assert.equal(item.source, 'manual');
  assert.equal(item.linkedTaskId, null);
  // vm 里创建的数组原型不同，用 JSON 归一后再比较
  assert.deepEqual(JSON.parse(JSON.stringify(R.normalizeRecords(null))), []);
});

test('mergeRecords：新 id 计入新增，新者胜覆盖旧内容', () => {
  const local = [{id: 'r1', content: '旧', createdAt: 10, updatedAt: 10}];
  const incoming = [
    {id: 'r2', content: '新记录', createdAt: 20, updatedAt: 20},
    {id: 'r1', content: '更新后', createdAt: 10, updatedAt: 30}
  ];
  const result = R.mergeRecords(local, incoming);
  assert.equal(result.added, 1);
  assert.equal(result.updated, 1);
  assert.equal(result.skipped, 0);
  assert.equal(result.records.find(item => item.id === 'r1').content, '更新后');
});

test('mergeRecords：旧的与内容相同的都计入跳过', () => {
  const local = [
    {id: 'r1', content: '内容', createdAt: 10, updatedAt: 10},
    {id: 'r2', content: '最新的', createdAt: 20, updatedAt: 50}
  ];
  const incoming = [
    {id: 'r1', content: '内容', createdAt: 10, updatedAt: 10},
    {id: 'r2', content: '旧的', createdAt: 20, updatedAt: 25}
  ];
  const result = R.mergeRecords(local, incoming);
  assert.equal(result.added, 0);
  assert.equal(result.updated, 0);
  assert.equal(result.skipped, 2);
  assert.equal(result.records.find(item => item.id === 'r2').content, '最新的');
});

test('searchRecords：命中内容、忽略大小写，空关键词不过滤', () => {
  const list = [
    {id: 'r1', content: '今天开了会', createdAt: 1},
    {id: 'r2', content: '读了 Design 一书', createdAt: 2}
  ];
  assert.deepEqual(R.searchRecords(list, 'design').map(item => item.id), ['r2']);
  assert.equal(R.searchRecords(list, '不会').length, 0);
  assert.equal(R.searchRecords(list, '  ').length, 2);
});

test('sortNewestFirst：按创建时间倒序且不改入参', () => {
  const list = [{id: 'a', createdAt: 1}, {id: 'b', createdAt: 3}, {id: 'c', createdAt: 2}];
  assert.deepEqual(JSON.parse(JSON.stringify(R.sortNewestFirst(list))).map(item => item.id), ['b', 'c', 'a']);
  assert.deepEqual(list.map(item => item.id), ['a', 'b', 'c']);
});
