/**
 * 课表导入解析测试（course-import.js）——零依赖，node --test 运行。
 * 跑法：node --test tests
 * 覆盖：内嵌 JSON、HTML 表格、通用元素、星期/时间解析、去重、任务转换。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'course-import.js'), 'utf8');
const api = require('../course-import.js');
const { parseWeekday, parseTimeRange, coursesToTasks } = api;

// 轻量 DOM 替身：只实现解析器用到的接口（querySelectorAll / textContent / dataset）。
function fakeCell(text) {
  return { textContent: text, dataset: {} };
}
function fakeRow(cells) {
  return { querySelectorAll: selector => {
    if (selector === 'th,td' || selector === 'td') return cells.map(text => ({ textContent: text, dataset: {} }));
    return [];
  }};
}
function fakeTable(rows) {
  return { querySelectorAll: selector => {
    if (selector === 'tr') return rows;
    return [];
  }};
}
function fakeDocument(tables, genericElements) {
  return {
    querySelectorAll: selector => {
      if (selector === 'table') return tables;
      return genericElements || [];
    }
  };
}

test('【绿】parseWeekday 识别中文星期与数字', () => {
  assert.equal(parseWeekday('星期一'), 1);
  assert.equal(parseWeekday('周三'), 3);
  assert.equal(parseWeekday('星期日'), 7);
  assert.equal(parseWeekday('周日'), 7);
  assert.equal(parseWeekday('3'), 3);
  assert.equal(parseWeekday(''), 0);
  assert.equal(parseWeekday('随便写'), 0);
});

test('【绿】parseTimeRange 提取起止时间', () => {
  assert.deepEqual(parseTimeRange('08:00-09:40'), ['08:00', '09:40']);
  assert.deepEqual(parseTimeRange('1-2节'), ['', '']);
  assert.deepEqual(parseTimeRange('14:00~15:40'), ['14:00', '15:40']);
  assert.deepEqual(parseTimeRange(''), ['', '']);
});

test('【绿】内嵌 JSON 解析：window.__TIMETABLE__', () => {
  const html = `<script>window.__TIMETABLE__=[{"kcmc":"高等数学","jsxm":"张老师","xqj":1,"kssj":"08:00","jssj":"09:40","cdmc":"教1-201"}];</script>`;
  const courses = api.parseCourseHtml(html);
  assert.equal(courses.length, 1);
  assert.equal(courses[0].title, '高等数学');
  assert.equal(courses[0].teacher, '张老师');
  assert.equal(courses[0].weekday, 1);
  assert.equal(courses[0].startTime, '08:00');
  assert.equal(courses[0].endTime, '09:40');
  assert.equal(courses[0].location, '教1-201');
});

test('【绿】HTML 表格解析：表头推断列角色', () => {
  const table = fakeTable([
    fakeRow(['星期', '时间', '课程名称', '教师', '地点']),
    fakeRow(['星期一', '08:00-09:40', '高等数学', '张老师', '教1-201']),
    fakeRow(['星期三', '10:00-11:40', '大学英语', '李老师', '教2-105'])
  ]);
  const courses = api.parseCourseHtml('<html></html>', fakeDocument([table]));
  assert.equal(courses.length, 2);
  assert.equal(courses[0].title, '高等数学');
  assert.equal(courses[0].weekday, 1);
  assert.equal(courses[0].location, '教1-201');
  assert.equal(courses[1].title, '大学英语');
});

test('【绿】无表头时按默认列序兜底', () => {
  const table = fakeTable([
    fakeRow(['', '', '', '', '']),
    fakeRow(['星期一', '08:00-09:40', '线性代数', '王老师', '教3-301'])
  ]);
  const courses = api.parseCourseHtml('<html></html>', fakeDocument([table]));
  assert.equal(courses.length, 1);
  assert.equal(courses[0].title, '线性代数');
  assert.equal(courses[0].teacher, '王老师');
});

test('【绿】去重：同课程同星期同时段只保留一条', () => {
  const table = fakeTable([
    fakeRow(['星期', '时间', '课程']),
    fakeRow(['星期一', '08:00-09:40', '高等数学']),
    fakeRow(['星期一', '08:00-09:40', '高等数学'])
  ]);
  const courses = api.parseCourseHtml('<html></html>', fakeDocument([table]));
  assert.equal(courses.length, 1);
});

test('【红→绿】空课程行被跳过', () => {
  const table = fakeTable([
    fakeRow(['星期', '时间', '课程']),
    fakeRow(['星期一', '08:00-09:40', '']),
    fakeRow(['星期一', '08:00-09:40', '数据结构'])
  ]);
  const courses = api.parseCourseHtml('<html></html>', fakeDocument([table]));
  assert.equal(courses.length, 1);
  assert.equal(courses[0].title, '数据结构');
});

test('【绿】coursesToTasks：有星期的课程映射到下一个该星期几', () => {
  // 2026-11-02 是周一。星期三 → 2026-11-04。
  const tasks = coursesToTasks([{ title: '大学英语', teacher: '李老师', location: '教2-105', weekday: 3, startTime: '10:00', endTime: '11:40' }], '2026-11-02');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].date, '2026-11-04');
  assert.equal(tasks[0].time, '10:00');
  assert.equal(tasks[0].category, '学习');
  assert.equal(tasks[0].note, '李老师 · 教2-105');
  assert.equal(tasks[0].source, 'course-import');
});

test('【绿】coursesToTasks：当天已过的星期取下周', () => {
  // 2026-11-02 是周一，星期日 → 下周 2026-11-08。
  const tasks = coursesToTasks([{ title: '社团活动', weekday: 7, startTime: '15:00' }], '2026-11-02');
  assert.equal(tasks[0].date, '2026-11-08');
});

test('【绿】coursesToTasks：无固定星期的课程不猜日期，保留原始时间线索', () => {
  const tasks = coursesToTasks([{ title: '讲座', teacher: '外校教授', startTime: '19:00', weeks: '1-8周' }], '2026-11-02');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].date, '2026-11-02');
  assert.equal(tasks[0].note, '外校教授 · 19:00 · 1-8周');
});

test('【绿】空输入返回空数组', () => {
  assert.deepEqual(api.parseCourseHtml(''), []);
  assert.deepEqual(api.parseCourseHtml(null), []);
  assert.deepEqual(coursesToTasks([], '2026-11-02'), []);
});

test('【绿】网格课表解析（正方/青果风格 td.td_wrap 网格）', () => {
  const con = {
    querySelector: sel => sel === '.title' ? {textContent: '计算机网络★'} : null,
    querySelectorAll: sel => sel === 'p' ? [
      {querySelector: () => ({getAttribute: () => '节/周'}), textContent: ' (1-2节)1-16周'},
      {querySelector: () => ({getAttribute: () => '上课地点'}), textContent: '   西10-C125'},
      {querySelector: () => ({getAttribute: () => '教师 '}), textContent: ' 于承敏'}
    ] : []
  };
  const cell = {id: '1-1', getAttribute: () => '2', querySelector: sel => sel === '.timetable_con' ? con : null};
  const headers = ['时间段', '节次', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'].map(t => ({textContent: t}));
  const tableFixture = {
    querySelectorAll: sel => sel === 'span.time' ? headers : sel === 'td.td_wrap' ? [cell] : []
  };
  const doc = {
    querySelectorAll: sel => sel === 'table' ? [tableFixture] : []
  };
  const courses = api.parseCourseHtml('<html>', doc);
  assert.equal(courses.length, 1);
  assert.equal(courses[0].title, '计算机网络★');
  assert.equal(courses[0].weekday, 1, '网格列 1 对应星期一');
  assert.equal(courses[0].teacher, '于承敏');
  assert.equal(courses[0].location, '西10-C125');
  assert.equal(courses[0].weeks, '1-16周');
});
