/**
 * 桌面组件快照单测（widget-snapshot.js）——零依赖，node --test 运行。
 * 组件展示的"今天上什么课、有什么任务"必须与 App 内口径一致，
 * 这里锁定：周次过滤、单双周、课程任务去重、完成状态、排序、跨天展开。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// courses.js 只在 window 全局下挂导出，按 tests/courses.test.js 的方式用 vm 加载。
const coursesSource = fs.readFileSync(path.join(__dirname, '..', 'courses.js'), 'utf8');
const coursesWindow = {};
vm.runInNewContext(coursesSource, {window: coursesWindow, Date, Intl, Math, JSON, String, Number, Map, Set, crypto: undefined}, {filename: 'courses.js'});
const coursesApi = coursesWindow.ShixuCourses;
const importApi = require('../course-import.js');
const {buildWidgetSnapshot} = require('../widget-snapshot.js');

const deps = {courses: coursesApi, courseImport: importApi};

function build(overrides = {}) {
  return buildWidgetSnapshot({
    todayISO: '2026-03-02', // 周一
    courses: [],
    tasks: [],
    termWeek: 1,
    days: 7,
    ...overrides
  }, deps);
}

test('buildWidgetSnapshot：缺少依赖或非法日期返回 null，调用方不覆盖旧快照', () => {
  assert.equal(buildWidgetSnapshot({todayISO: '2026-03-02'}, {}), null);
  assert.equal(buildWidgetSnapshot({todayISO: 'bad'}, deps), null);
  assert.equal(buildWidgetSnapshot(null, deps), null);
});

test('buildWidgetSnapshot：7 天逐日展开，星期标签正确', () => {
  const snap = build();
  assert.equal(snap.days.length, 7);
  assert.deepEqual(snap.days.map(d => d.date).join(','),
    '2026-03-02,2026-03-03,2026-03-04,2026-03-05,2026-03-06,2026-03-07,2026-03-08');
  assert.deepEqual(snap.days.map(d => d.weekdayLabel).join(','),
    '周一,周二,周三,周四,周五,周六,周日');
  assert.equal(snap.todayISO, '2026-03-02');
  assert.equal(snap.version, 1);
});

test('buildWidgetSnapshot：课程按星期落到对应天，带可读时段与地点', () => {
  const courses = [{
    id: 'c1', title: '计算机网络★', teacher: '于承敏', location: '西10-C125',
    weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周', startTime: '', endTime: ''
  }];
  const snap = build({courses});
  const monday = snap.days[0];
  assert.equal(monday.courses.length, 1);
  assert.equal(monday.courses[0].title, '计算机网络★');
  assert.equal(monday.courses[0].periodLabel, '第1-2节');
  assert.equal(monday.courses[0].daypartLabel, '上午');
  assert.equal(monday.courses[0].locationLabel, '西10-C125');
  assert.equal(snap.days[1].courses.length, 0, '周二没有课');
});

test('buildWidgetSnapshot：单双周按当前周过滤', () => {
  const courses = [
    {id: 'odd', title: '单周课', weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周(单)'},
    {id: 'even', title: '双周课', weekday: 1, period: 3, endPeriod: 4, weeks: '1-16周(双)'}
  ];
  // 第 1 周（单周）：只有单周课
  const week1 = build({courses, termWeek: 1});
  assert.deepEqual(week1.days[0].courses.map(c => c.id).join(','), 'odd');
  // 第 2 周（双周）：只有双周课
  const week2 = build({courses, termWeek: 2});
  assert.deepEqual(week2.days[0].courses.map(c => c.id).join(','), 'even');
});

test('buildWidgetSnapshot：有学期锚点时按日期精确计算周次，termWeek 不再外推', () => {
  const courses = [{id: 'odd', title: '单周课', weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周(单)'}];
  // 学期从 2026-02-23 开始，2026-03-02 是第 2 周（双周）→ 单周课不出现
  const snap = build({courses, termStartISO: '2026-02-23', termWeek: 1});
  assert.equal(snap.days[0].courses.length, 0);
  assert.equal(snap.termWeek, 2);
});

test('buildWidgetSnapshot：周次未知时不过滤（宁可多显示）', () => {
  const courses = [{id: 'odd', title: '单周课', weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周(单)'}];
  const snap = build({courses, termWeek: 0});
  assert.equal(snap.days[0].courses.length, 1);
});

test('buildWidgetSnapshot：课程任务的完成状态映射到课程卡片', () => {
  const courses = [{id: 'c1', title: '高数', weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周'}];
  const taskId = `${importApi.stableCourseId(courses[0])}@2026-03-02`;
  const snap = build({
    courses,
    tasks: [{id: taskId, title: '高数', date: '2026-03-02', source: 'course-import', done: true}]
  });
  assert.equal(snap.days[0].courses[0].done, true, '勾掉的课在组件里也显示已完成');
  assert.equal(snap.days[0].tasks.length, 0, '课程任务不进待办区，避免重复');
});

test('buildWidgetSnapshot：待办任务按天归位、已完成排后面、按时间排序', () => {
  const snap = build({
    tasks: [
      {id: 't1', title: '写周报', date: '2026-03-02', time: '18:00', done: false},
      {id: 't2', title: '交材料', date: '2026-03-02', time: '09:00', done: false},
      {id: 't3', title: '已完成的', date: '2026-03-02', time: '07:00', done: true},
      {id: 't4', title: '明天的', date: '2026-03-03', time: '', done: false}
    ]
  });
  const monday = snap.days[0];
  assert.deepEqual(monday.tasks.map(t => t.id).join(','), 't2,t1,t3', '按时间排，完成的沉底');
  assert.deepEqual(snap.days[1].tasks.map(t => t.id).join(','), 't4');
  assert.equal(monday.tasks[0].time, '09:00');
  assert.equal(snap.days[1].tasks[0].time, '', '非法/缺失时间清空');
});

test('buildWidgetSnapshot：days 参数夹紧到 1..14', () => {
  assert.equal(build({days: 0}).days.length, 7, '非法值回落到默认 7');
  assert.equal(build({days: 30}).days.length, 14);
  assert.equal(build({days: 3}).days.length, 3);
});
