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
const { parseWeekday, parseTimeRange, coursesToTasks, expandCourseTasks, termWeekOf } = api;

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

test('【绿】网格单元格：叠放多门课全部解析', () => {
  function con(title, periodText, teacher, location) {
    return {
      querySelector: sel => sel === '.title' ? {textContent: title} : null,
      querySelectorAll: sel => sel === 'p' ? [
        {querySelector: () => ({getAttribute: () => '节/周'}), textContent: ` ${periodText}`},
        {querySelector: () => ({getAttribute: () => '上课地点'}), textContent: ` ${location}`},
        {querySelector: () => ({getAttribute: () => '教师 '}), textContent: ` ${teacher}`}
      ] : []
    };
  }
  const cons = [
    con('中国共产党历史★', '(9-10节)1-8周', '董怀良', '西3-C121'),
    con('形势与政策（三）★', '(9-10节)14-17周', '孟庆溥', '西11-C107')
  ];
  // 真实页面一个 td 里叠放两个 .timetable_con；旧实现只取第一个。
  const cell = {
    id: '2-9',
    getAttribute: () => '2',
    querySelector: sel => sel === '.timetable_con' ? cons[0] : null,
    querySelectorAll: sel => sel === '.timetable_con' ? cons : []
  };
  const headers = ['时间段', '节次', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'].map(t => ({textContent: t}));
  const tableFixture = {
    querySelectorAll: sel => sel === 'span.time' ? headers : sel === 'td.td_wrap' ? [cell] : []
  };
  const courses = api.parseCourseHtml('<html>', {querySelectorAll: sel => sel === 'table' ? [tableFixture] : []});
  assert.equal(courses.length, 2, '叠放格里两门课都要保留');
  assert.deepEqual(courses.map(c => c.title).sort(), ['中国共产党历史★', '形势与政策（三）★'].sort());
  assert.ok(courses.every(c => c.weekday === 2 && c.period === 9 && c.endPeriod === 10));
});

test('【绿】parseGridWeeks：多段周次完整保留', () => {
  const {parseGridWeeks} = api._internal;
  // 回归：旧实现只取第一段，"1-2周,4-16周" 被截成 "1-2周"，第 3 周起整门课消失。
  assert.equal(parseGridWeeks('(5-6节)1-2周,4-16周'), '1-2周,4-16周');
  assert.equal(parseGridWeeks('(9-10节)3周'), '3周');
  assert.equal(parseGridWeeks('(3-4节)2-16周(双)'), '2-16周(双)');
  assert.equal(parseGridWeeks('(1-2节) 1 - 16 周'), '1-16周', '空白折叠');
  assert.equal(parseGridWeeks('(1-2节)'), '', '无周次返回空串');
  assert.equal(parseGridWeeks(''), '');
});

test('【绿】expandCourseTasks：逐日展开并按周次过滤', () => {
  const courses = [
    {title: '计算机网络', weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周', teacher: '于承敏', location: '西10-C125'},
    {title: '单周课', weekday: 1, period: 3, endPeriod: 4, weeks: '1-15周(单)', teacher: '', location: ''}
  ];
  // 2026-11-02 是周一，学期第 1 周（termStartISO=2026-11-02）。
  const tasks = expandCourseTasks(courses, '2026-11-02', 14, {termStartISO: '2026-11-02'});
  const dates = tasks.map(t => t.date).sort();
  // 两周窗口：第 1 周周一 11-02、第 2 周周一 11-09；单周课第 2 周不出现。
  assert.deepEqual(dates, ['2026-11-02', '2026-11-02', '2026-11-09'], '第 1 周两门，第 2 周只有非单周课');
  assert.equal(tasks.filter(t => t.date === '2026-11-09').length, 1);
  assert.equal(tasks.find(t => t.date === '2026-11-09').title, '计算机网络');
});

test('【绿】expandCourseTasks：任务 id 按课程+日期稳定', () => {
  const course = {title: '数据结构', weekday: 3, period: 1, endPeriod: 2, weeks: '1-16周', teacher: '韩玉艳', location: '西10-C125'};
  const a = expandCourseTasks([course], '2026-11-02', 7, {termStartISO: '2026-11-02'});
  const b = expandCourseTasks([course], '2026-11-02', 7, {termStartISO: '2026-11-02'});
  assert.equal(a.length, 1);
  assert.equal(a[0].date, '2026-11-04', '周三');
  assert.equal(a[0].id, b[0].id, '同一课程同一日期 → 同一 id（重复同步不堆叠）');
  assert.ok(a[0].id.endsWith('@2026-11-04'), 'id 含日期');
  assert.equal(a[0].source, 'course-import');
});

test('【绿】expandCourseTasks：未知周次不过滤，宁多不丢', () => {
  const courses = [{title: '单周课', weekday: 1, period: 3, endPeriod: 4, weeks: '1-15周(单)'}];
  // 没有学期锚点也没有当前周 → 无法判断周次，所有周一都展开。
  const tasks = expandCourseTasks(courses, '2026-11-02', 21, {});
  assert.equal(tasks.length, 3, '三个周一的单周课都保留');
});

test('【绿】termWeekOf：有锚点按日期精确，无锚点按当前周近似', () => {
  assert.equal(termWeekOf('2026-11-02', {termStartISO: '2026-11-02'}), 1);
  assert.equal(termWeekOf('2026-11-09', {termStartISO: '2026-11-02'}), 2);
  assert.equal(termWeekOf('2026-11-02', {termWeek: 8, todayISO: '2026-11-02'}), 8);
  assert.equal(termWeekOf('2026-11-09', {termWeek: 8, todayISO: '2026-11-02'}), 9);
  assert.equal(termWeekOf('2026-11-09', {}), 0, '无任何锚点 → 0（调用方据此跳过过滤）');
});

test('【绿】parsePracticeEntry：;; 空段跳过，周次取最后一个 / 之后，(共N周) 不算标题', () => {
  const { parsePracticeEntry } = api._internal;
  const one = parsePracticeEntry('数据结构课程设计（课程设计）●马鸣啸(共18周)/1-18周');
  assert.ok(one, '正常段落应解析');
  assert.equal(one.title, '数据结构课程设计（课程设计）');
  assert.equal(one.teacher, '马鸣啸');
  assert.equal(one.weeks, '1-18周');
  assert.equal(one.weekday, 0, '实践课程没有星期');
  assert.equal(one.period, 0, '实践课程没有节次');
  assert.equal(parsePracticeEntry(''), null, '空段（;; 的中间）返回 null');
  assert.equal(parsePracticeEntry('   '), null, '纯空白段返回 null');
  const bare = parsePracticeEntry('工程训练(共16周)/3-8周');
  assert.equal(bare.title, '工程训练');
  assert.equal(bare.teacher, '', '无 ● 时教师为空而不是整段当教师');
  assert.equal(bare.weeks, '3-8周');
});

test('【绿】实践课程行：; 与 ； 混用、重复分隔符（;;）、结尾 ; 都不丢课', () => {
  const { parsePracticeCourses } = api._internal;
  const table = { querySelectorAll: sel => sel === 'td' ? [{ textContent: '实践课程：A课(共18周)/1-18周;;B课(共18周)/1-18周；C课(共18周)/2-16周(双);' }] : [] };
  const list = parsePracticeCourses(table);
  assert.equal(list.length, 3, '三门课都要解析出来');
  assert.equal(list.map(c => c.title).join(','), 'A课,B课,C课');
  assert.equal(list[2].weeks, '2-16周(双)', '周次修饰符保留');
  // 没有"实践课程"字样的单元格不产出课程
  const plain = { querySelectorAll: sel => sel === 'td' ? [{ textContent: '普通单元格' }] : [] };
  assert.equal(parsePracticeCourses(plain).length, 0);
});
