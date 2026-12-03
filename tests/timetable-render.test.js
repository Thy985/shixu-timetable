/**
 * 网格课表渲染单测（timetable-render.js）——零依赖，node --test 运行。
 * 覆盖：isInWeek 过滤、重叠课程分组、网格定位参数、单双周、降级列表。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('../timetable-render.js');
const { renderTimetableGrid, groupOverlapCourses } = api;

// 复用真实 courses.js 的 isInWeek（单双周语义与生产一致）
const vm = require('node:vm');
const fs = require('node:fs');
const coursesWindow = {};
vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname, '..', 'courses.js'), 'utf8'),
  {window: coursesWindow, Date, Intl, Math, JSON, String, Number, Map, Set}, {filename: 'courses.js'});
const isInWeek = {isInWeek: (course, week) => coursesWindow.ShixuCourses.isInWeek(course, week)};
const deps = {...isInWeek, searchCourses: list => list, escapeHtml: v => String(v == null ? '' : v)};

function course(over) {
  return {
    id: over.id || `c${Math.random().toString(36).slice(2, 8)}`,
    title: over.title || '课程',
    teacher: over.teacher || '',
    location: over.location || '',
    weekday: over.weekday === undefined ? 1 : over.weekday,
    period: over.period === undefined ? 1 : over.period,
    endPeriod: over.endPeriod === undefined ? (over.period || 1) : over.endPeriod,
    weeks: over.weeks || '',
    importedAt: 1, updatedAt: 1
  };
}

test('【绿】isInWeek 过滤：单双周课只在对应周显示', () => {
  const odd = course({title: '单周课', weeks: '1-16周(单)', weekday: 1, period: 1});
  const even = course({title: '双周课', weeks: '1-16周(双)', weekday: 1, period: 3});
  const plain = course({title: '全周课', weeks: '1-16周', weekday: 2, period: 1});
  const result = renderTimetableGrid([odd, even, plain], 3, deps);
  assert.ok(result.html.includes('全周课'), '第 3 周（单周）应显示全周课');
  assert.ok(result.html.includes('单周课'), '第 3 周（单周）应显示单周课');
  assert.ok(!result.html.includes('双周课'), '第 3 周（单周）不应显示双周课');
  const result2 = renderTimetableGrid([odd, even, plain], 4, deps);
  assert.ok(result2.html.includes('双周课'), '第 4 周（双周）应显示双周课');
  assert.ok(!result2.html.includes('单周课'), '第 4 周（双周）不应显示单周课');
});

test('【绿】网格定位：课程按 (startPeriod, weekday) 定位，duration 决定跨行', () => {
  const result = renderTimetableGrid([
    course({title: 'A', weekday: 2, period: 1, endPeriod: 1}),
    course({title: 'B', weekday: 2, period: 3, endPeriod: 4}),
    course({title: 'C', weekday: 5, period: 5, endPeriod: 5})
  ], 1, deps);
  assert.ok(result.html.includes('grid-row:2 / span 1; grid-column:3'), 'A：周二第 1 节');
  assert.ok(result.html.includes('grid-row:4 / span 2; grid-column:3'), 'B：周二第 3-4 节占 2 行');
  assert.ok(result.html.includes('grid-row:6 / span 1; grid-column:6'), 'C：周五第 5 节');
  assert.ok(result.hasGrid);
});

test('【绿】重叠课程分组：同星期节次相交合并为"N 门重叠 · 点按查看"', () => {
  const a = course({id: 'a', title: 'A', weekday: 1, period: 1, endPeriod: 2});
  const b = course({id: 'b', title: 'B', weekday: 1, period: 1, endPeriod: 2}); // 与 A 重叠
  const c = course({id: 'c', title: 'C', weekday: 1, period: 3, endPeriod: 4}); // 不重叠
  const result = renderTimetableGrid([a, b, c], 1, deps);
  assert.ok(result.html.includes('2 门重叠 · 点按查看'), 'A+B 合并为重叠组');
  assert.ok(!result.html.includes('>A<') && !result.html.includes('>B<'), 'A/B 不再单独展示');
  assert.ok(result.html.includes('>C<'), 'C 正常展示');
  assert.ok(result.html.includes('is-conflict'), '重叠卡片带冲突标记');
  assert.ok(result.html.includes('data-course-group="a,b"'), '组数据挂在卡片上');
});

test('【绿】不重叠课程不误报冲突', () => {
  const a = course({id: 'a', title: 'A', weekday: 1, period: 1, endPeriod: 2});
  const b = course({id: 'b', title: 'B', weekday: 1, period: 3, endPeriod: 4}); // 接在 A 后
  const result = renderTimetableGrid([a, b], 1, deps);
  assert.ok(!result.html.includes('is-conflict'), '前后相接不算重叠');
  assert.ok(result.html.includes('>A<') && result.html.includes('>B<'), '两门都正常展示');
});

test('【绿】无节次课程降级"未排节次"列表', () => {
  const withP = course({title: '有节次', weekday: 1, period: 1});
  const noP = course({title: '无节次', weekday: 0, period: 0});
  const result = renderTimetableGrid([withP, noP], 1, deps);
  assert.ok(result.html.includes('未排节次'), '降级列表标题');
  assert.ok(result.html.includes('>无节次<'), '无节次课在列表里');
  assert.ok(result.hasGrid, '有节次课仍在网格');
});

test('【绿】空课表显示空状态', () => {
  const result = renderTimetableGrid([], 1, deps);
  assert.ok(result.html.includes('本周没有课程'));
  assert.ok(!result.hasGrid);
});

test('【绿】groupOverlapCourses：跨天课程互不影响', () => {
  const a = course({id: 'a', title: 'A', weekday: 1, period: 1, endPeriod: 2});
  const b = course({id: 'b', title: 'B', weekday: 2, period: 1, endPeriod: 2}); // 同节次不同天
  const {displayCourses, overlapGroups} = groupOverlapCourses([a, b]);
  assert.equal(overlapGroups.length, 0, '不同天不算重叠');
  assert.equal(displayCourses.length, 2);
});

test('【绿】卡片标题行数随 span 增长，且写进卡片 CSS 变量（WebView 只能靠 line-clamp 截断）', () => {
  const {chipLineBudget} = api;
  const one = chipLineBudget(1);
  const two = chipLineBudget(2);
  const three = chipLineBudget(3);
  assert.ok(two.desktop >= one.desktop && three.desktop >= two.desktop, '桌面：节次越多可容纳行数不减');
  assert.ok(two.mobile >= one.mobile && three.mobile >= two.mobile, '手机：节次越多可容纳行数不减');
  assert.ok(one.desktop >= 1 && one.mobile >= 1, '单节次至少一行');

  const result = renderTimetableGrid([
    course({id: 'p1', title: '计算机网络', weekday: 1, period: 1, endPeriod: 2})
  ], 1, deps);
  assert.ok(/--chip-lines-desktop:\d+/.test(result.html), '卡片带桌面行数变量');
  assert.ok(/--chip-lines-mobile:\d+/.test(result.html), '卡片带手机行数变量');
});

test('【绿】单节次卡片放不下两行标题 + 教师时，省略教师行（空间让给标题）', () => {
  const {chipLineBudget} = api;
  assert.equal(chipLineBudget(1).showTeacher, false, '1 节：标题两行优先，教师进详情页');
  assert.equal(chipLineBudget(2).showTeacher, true, '2 节：标题两行 + 教师都放得下');
  const result = renderTimetableGrid([
    course({id: 'p1', title: '体育', teacher: '王老师', weekday: 1, period: 1, endPeriod: 1})
  ], 1, deps);
  assert.ok(!result.html.includes('course-chip-teacher'), '单节次卡片不渲染教师行');
});

test('【红→绿】行高不再内联写死：手机媒体查询的 --period-height 必须能生效', () => {
  // 回归：renderTimetableGrid 曾内联 style="--period-height:42px"，优先级高于
  // styles.css 的 @media (max-width:600px) { .course-schedule { --period-height:46px } }，
  // 导致手机上卡片只有 42px 高，长标题溢出压到下一行。
  const result = renderTimetableGrid([
    course({id: 'p1', title: 'A', weekday: 1, period: 1, endPeriod: 2})
  ], 1, deps);
  assert.ok(!/--period-height\s*:/.test(result.html), '网格不内联定义行高变量（var() 引用允许）');
  assert.ok(result.html.includes('grid-template-rows:auto repeat('), '行数仍按最大节次生成');
});

test('【绿】gridEditing：空白格渲染命中区，已占用格不渲染', () => {
  const editingDeps = {...deps, gridEditing: true};
  const result = renderTimetableGrid([
    course({id: 'a', title: 'A', weekday: 1, period: 1, endPeriod: 2})
  ], 1, editingDeps);
  assert.ok(result.html.includes('data-slot-weekday="1" data-slot-period="3"'), '周一第 3 节是空白格');
  assert.ok(result.html.includes('data-slot-weekday="2" data-slot-period="1"'), '周二第 1 节是空白格');
  assert.ok(!result.html.includes('data-slot-weekday="1" data-slot-period="1"'), '周一第 1 节有课，不铺命中区');
  assert.ok(!result.html.includes('data-slot-weekday="1" data-slot-period="2"'), '周一第 2 节在课程跨度内，不铺命中区');
  assert.ok(result.html.includes('role="button"'), '命中区可聚焦，键盘可操作');
});

test('【绿】gridEditing：空课表也铺出可点按的网格（不落空状态）', () => {
  const result = renderTimetableGrid([], 1, {...deps, gridEditing: true});
  assert.ok(result.hasGrid, '可编辑模式总是渲染网格');
  assert.ok(result.html.includes('data-slot-weekday="1" data-slot-period="1"'), '第一格可点按');
  assert.ok(!result.html.includes('本周没有课程'), '不再显示空状态');
  const min = api.MIN_GRID_PERIODS;
  assert.ok(result.html.includes(`repeat(${min}, var(--period-height))`), `至少铺 ${min} 节，留出补课空间`);
});

test('【绿】非编辑模式不渲染空白格命中区（预览页/只读视图保持原样）', () => {
  const result = renderTimetableGrid([
    course({id: 'a', title: 'A', weekday: 1, period: 1, endPeriod: 2})
  ], 1, deps);
  assert.ok(!result.html.includes('data-slot-weekday'), '默认只读，不铺命中区');
  assert.ok(!result.html.includes('data-slot-period'));
});

test('【绿】gridEditing：多周课程只按本周是否出现决定占用，不把别的周的课当空白', () => {
  const odd = course({id: 'odd', title: '单周课', weeks: '1-16周(单)', weekday: 2, period: 1, endPeriod: 2});
  const week2 = renderTimetableGrid([odd], 2, {...deps, gridEditing: true});
  assert.ok(week2.html.includes('data-slot-weekday="2" data-slot-period="1"'), '双周课不在本周，该格可点按新增');
  const week1 = renderTimetableGrid([odd], 1, {...deps, gridEditing: true});
  assert.ok(!week1.html.includes('data-slot-weekday="2" data-slot-period="1"'), '单周课在本周，该格被占用');
});

test('【绿】重叠分组是连通分量：A(1-2) B(2-3) C(3-4) 传递相交合并为一组', () => {
  // 回归：旧实现每门课只跟"组首"比区间——A 与 B 相交成组后，C 只跟 A(1-2) 比，
  // 3-4 不与 1-2 相交就被漏在组外，同一时段出现两组各自"重叠"。
  const a = course({id: 'a', title: 'A', weekday: 1, period: 1, endPeriod: 2});
  const b = course({id: 'b', title: 'B', weekday: 1, period: 2, endPeriod: 3});
  const c = course({id: 'c', title: 'C', weekday: 1, period: 3, endPeriod: 4});
  const {displayCourses, overlapGroups} = groupOverlapCourses([a, b, c]);
  assert.equal(overlapGroups.length, 1, '三节课应合并为一个重叠组');
  assert.deepEqual(overlapGroups[0].courses.map(x => x.id).sort(), ['a', 'b', 'c'], '组内含全部三节');
  assert.equal(displayCourses.length, 1, '网格上只显示组首一张卡片');
  assert.equal(displayCourses[0].title, '3 门重叠 · 点按查看');
});

test('【绿】重叠分组：不相交的课仍单独成组，不会被并到前一组的区间里', () => {
  const a = course({id: 'a', title: 'A', weekday: 1, period: 1, endPeriod: 2});
  const b = course({id: 'b', title: 'B', weekday: 1, period: 2, endPeriod: 3});
  const d = course({id: 'd', title: 'D', weekday: 1, period: 6, endPeriod: 7});
  const e = course({id: 'e', title: 'E', weekday: 1, period: 7, endPeriod: 8});
  const {overlapGroups} = groupOverlapCourses([a, b, d, e]);
  assert.equal(overlapGroups.length, 2, '两组互不相交');
  assert.deepEqual(overlapGroups[0].courses.map(x => x.id), ['a', 'b']);
  assert.deepEqual(overlapGroups[1].courses.map(x => x.id), ['d', 'e']);
});
