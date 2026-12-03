/**
 * 课表功能回归测试（P0/P1 修复的回归保护）——零依赖，node --test 运行。
 * 每个用例对应一次真实修复：
 * - /s+/ → /\s+/ 空白折叠（原 bug：匹配字母 s）
 * - 私有区字符 - 转义清理
 * - 内嵌 JSON 括号配对提取（原 bug：非贪婪正则遇嵌套截断）
 * - mergeCourses contentKey 含 period/endPeriod
 * - 渲染节次时间标签
 * - XSS 转义
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('../course-import.js');
const { parseCourseHtml, coursesToTasks } = api;
const { stableCourseId } = api._internal;

// 网格课表 DOM 替身（按真实结构：td.td_wrap > .timetable_con > .title + p[title]）
function gridCell({id, rowspan, title, paragraphs}) {
  const con = {
    querySelector: sel => sel === '.title' ? {textContent: title} : null,
    querySelectorAll: sel => sel === 'p' ? paragraphs : []
  };
  return {
    id,
    getAttribute: name => name === 'rowspan' ? String(rowspan || 1) : null,
    querySelector: sel => sel === '.timetable_con' ? con : null
  };
}
function gridDoc(cells) {
  const headers = ['时间段', '节次', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日']
    .map(t => ({textContent: t}));
  const table = {
    querySelectorAll: sel => sel === 'span.time' ? headers : sel === 'td.td_wrap' ? cells : []
  };
  return {querySelectorAll: sel => sel === 'table' ? [table] : []};
}
function labeledP(label, text) {
  return {
    querySelector: () => ({getAttribute: () => label}),
    textContent: text
  };
}

test('回归：单元格多行文本空白折叠（/\\s+/ 而非 /s+/）', () => {
  // 真实 DOM 里 cell 文本含换行/制表符；旧 bug 会保留原始空白甚至删掉字母 s
  const cell = gridCell({
    id: '1-1', rowspan: 1, title: '数据结构',
    paragraphs: [
      labeledP('节/周', '\t(1-2节)\n1-16周\t'),
      labeledP('上课地点', '\n  西10-C125\n'),
      labeledP('教师 ', '\t于承敏 ')
    ]
  });
  const courses = parseCourseHtml('<html>', gridDoc([cell]));
  assert.equal(courses.length, 1);
  assert.equal(courses[0].teacher, '于承敏', '多行教师文本折叠为单行');
  assert.equal(courses[0].location, '西10-C125', '多行地点文本折叠为单行');
  assert.equal(courses[0].weeks, '1-16周');
});

test('回归：私有区字符（glyphicon）被清理', () => {
  // U+E001 私有区字形混入课程名（glyphicon 图标），必须被清理
  const cell = gridCell({
    id: '1-1', rowspan: 1, title: '数据结构',
    paragraphs: [labeledP('节/周', '(1-2节)1-16周')]
  });
  const courses = parseCourseHtml('<html>', gridDoc([cell]));
  assert.equal(courses.length, 1);
  assert.equal(courses[0].title, '数据结构', '私有区字符被移除');
});

test('回归：内嵌 JSON 嵌套结构完整提取（括号配对）', () => {
  // "courses" 数组含嵌套对象数组；非贪婪正则会在第一个 ] 截断导致 JSON.parse 失败
  const html = `<script>
    var state = {"courses": [
      {"kcmc": "高等数学", "jsxm": "张老师", "xqj": 1, "kssj": "08:00", "jssj": "09:40", "cdmc": "教1-201", "extra": [1, 2]},
      {"kcmc": "大学英语", "jsxm": "李老师", "xqj": 3, "kssj": "10:00", "jssj": "11:40", "cdmc": "教2-105", "extra": [{"a": 1}]}
    ], "total": 2};
  </script>`;
  const courses = parseCourseHtml(html);
  assert.equal(courses.length, 2, '嵌套数组不截断，两门课都解析');
  assert.equal(courses[0].title, '高等数学');
  assert.equal(courses[1].title, '大学英语');
  assert.equal(courses[1].weekday, 3);
});

test('回归：window.__TIMETABLE__ 嵌套 JSON 完整提取', () => {
  const html = `<script>window.__TIMETABLE__=[
    {"kcmc": "A", "xqj": 1},
    {"kcmc": "B", "xqj": 2},
    {"kcmc": "C", "xqj": 3, "nested": [{"deep": true}, {"deep": false}]}
  ];</script>`;
  const courses = parseCourseHtml(html);
  assert.equal(courses.length, 3, '第三个对象含嵌套数组，整体不截断');
  assert.deepEqual(courses.map(c => c.title), ['A', 'B', 'C']);
});

test('滚动提醒：过期 recurring 任务推到下一个该星期几', () => {
  const {rollRecurringTasks} = api;
  // 2026-11-02 是周一。任务日期是上周三（2026-10-28），过期 → 推到 2026-11-04。
  const list = [
    {id: 't1', title: '数据结构', date: '2026-10-28', recurring: true, courseWeekday: 3, done: false, completedAt: null},
    {id: 't2', title: '未过期课', date: '2026-11-05', recurring: true, courseWeekday: 4, done: false},
    {id: 't3', title: '已完成课', date: '2026-10-28', recurring: true, courseWeekday: 3, done: true, completedAt: 1},
    {id: 't4', title: '普通任务', date: '2026-10-01', done: false}
  ];
  const {next, changed} = rollRecurringTasks(list, '2026-11-02');
  assert.equal(changed, true);
  assert.equal(next[0].date, '2026-11-04', '过期周期任务滚动到下一个周三');
  assert.equal(next[0].done, false, '滚动后重置为未完成');
  assert.equal(next[1].date, '2026-11-05', '未过期不动');
  assert.equal(next[2].date, '2026-10-28', '已完成的不滚动');
  assert.equal(next[3].date, '2026-10-01', '非 recurring 任务不动');
});

test('ICS 导出：生成合法 VEVENT，含时间/地点/教师', () => {
  const {coursesToIcs} = api;
  const ics = coursesToIcs([
    {title: '数据结构', teacher: '于承敏', location: '西10-C125', weekday: 3, startTime: '10:00', endTime: '11:40', weeks: '1-16周', id: 'abc'}
  ], {termStartISO: '2026-09-07', totalWeeks: 16});
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'), 'ICS 头');
  assert.ok(ics.includes('END:VCALENDAR'), 'ICS 尾');
  assert.ok(ics.includes('SUMMARY:数据结构'), '课程名');
  assert.ok(ics.includes('LOCATION:西10-C125'), '地点');
  assert.ok(ics.includes('DESCRIPTION:教师：于承敏'), '教师进 DESCRIPTION');
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260909T100000'), '第 1 周周三 10:00（2026-09-07 是周一）');
  assert.ok(ics.includes('DTEND;TZID=Asia/Shanghai:20260909T114000'), '结束 11:40');
  assert.ok(!ics.includes('RRULE'), '展开法不用 RRULE（单双周无法表达）');
});

test('ICS 导出：单双周只展开对应周', () => {
  const {coursesToIcs} = api;
  const ics = coursesToIcs([
    {title: '单周课', weekday: 1, startTime: '08:00', endTime: '09:40', weeks: '1-16周(单)', id: 'x1'}
  ], {termStartISO: '2026-09-07', totalWeeks: 16});
  // 单周：1,3,5,...,15 → 8 个事件
  const eventCount = (ics.match(/BEGIN:VEVENT/g) || []).length;
  assert.equal(eventCount, 8, '1-16(单) 只有 8 个单周');
  assert.ok(/-w1@shixu/.test(ics), 'UID 含周次');
  assert.ok(!/-w2@shixu/.test(ics), '双周不生成事件');
});

test('ICS 导出：无起止时间的课程跳过；无星期跳过', () => {
  const {coursesToIcs} = api;
  const ics = coursesToIcs([
    {title: '无时间课', weekday: 1, startTime: '', endTime: '', weeks: '', id: 'a'},
    {title: '无星期课', weekday: 0, startTime: '08:00', endTime: '09:40', weeks: '', id: 'b'}
  ], {termStartISO: '2026-09-07'});
  assert.ok(!ics.includes('SUMMARY'), '两门课都不生成事件');
});

test('滚动提醒：无周期任务时 changed=false', () => {
  const {rollRecurringTasks} = api;
  const list = [{id: 't1', title: '普通', date: '2026-10-01', done: false}];
  const {next, changed} = rollRecurringTasks(list, '2026-11-02');
  assert.equal(changed, false);
  assert.equal(next[0].date, '2026-10-01');
});

test('回归：stableCourseId 确定性（同课程同 id，可重复导入跳过）', () => {
  const course = {title: '数据结构', weekday: 1, startTime: '08:00', location: '西10-C125', teacher: '于承敏'};
  assert.equal(stableCourseId(course), stableCourseId(course), '同内容 → 同 id');
  const other = {...course, teacher: '王老师'};
  assert.notEqual(stableCourseId(course), stableCourseId(other), '不同内容 → 不同 id（一般情况）');
  // 回归：随机 id / 导入时间戳不参与身份，否则每次导入都会生成新 id、记录无限堆叠。
  assert.equal(stableCourseId({...course, id: 'uuid-1', importedAt: 1}), stableCourseId({...course, id: 'uuid-2', importedAt: 9}), 'id/时间戳不影响身份');
  // 同课两个时段（节次不同）是真实两条，必须保持不同 id。
  assert.notEqual(stableCourseId({...course, period: 1}), stableCourseId({...course, period: 5}), '节次不同 → 不同 id');
});

test('回归：XSS 转义——课程标题含 HTML 注入不执行', () => {
  const render = require('../timetable-render.js').renderTimetableGrid;
  const evil = {id: 'x1', title: '<script>alert(1)</script>', teacher: '', location: '', weekday: 1, period: 1, endPeriod: 1, weeks: '', importedAt: 1, updatedAt: 1};
  // 不注入 escapeHtml——走模块内置转义（生产路径）
  const result = render([evil], 1, {searchCourses: l => l});
  assert.ok(!result.html.includes('<script>alert(1)</script>'), '原始标签不出现在输出');
  assert.ok(result.html.includes('&lt;script&gt;'), '被转义为实体');
});
