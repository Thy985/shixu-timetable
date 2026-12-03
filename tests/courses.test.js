/**
 * 课程数据层单测（courses.js 纯函数）——零依赖，node --test 运行。
 * 跑法：node --test tests/courses.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'courses.js'), 'utf8');

function load() {
  const window = {};
  vm.runInNewContext(source, {window, Date, Intl, Math, JSON, String, Number, Map, Set, crypto: undefined}, {filename: 'courses.js'});
  return window.ShixuCourses;
}

const C = load();

test('createCourse：字段规范化，非法 weekday 夹到 0~7，非法时间清空', () => {
  const course = C.createCourse({title: ' 高等数学 ', teacher: '张老师', location: '教1-201', weekday: 3, startTime: '8:00', endTime: '', weeks: '1-16周'}, 1700000000000);
  assert.equal(course.title, '高等数学');
  assert.equal(course.weekday, 3);
  assert.equal(course.startTime, '', '非 HH:MM 格式清空，不猜时间');
  assert.equal(course.updatedAt, 1700000000000);
  assert.equal(course.reminderDismissed, false);
  assert.equal(typeof course.id, 'string');
});

test('createCourse：weekday 越界夹紧，空标题返回 null', () => {
  assert.equal(C.createCourse({title: 'x', weekday: 9}).weekday, 7, '>7 夹到 7');
  assert.equal(C.createCourse({title: 'x', weekday: -2}).weekday, 0, '<0 夹到 0');
  assert.equal(C.createCourse({title: '  '}), null);
  assert.equal(C.createCourse(null), null);
});

test('normalizeCourses：脏数据过滤 + 字段兜底', () => {
  const list = C.normalizeCourses([
    null,
    {title: '大学英语', weekday: '3', startTime: '10:00'},
    {title: '损坏的行', weekday: 'abc'},
    {title: '', weekday: 1}
  ]);
  assert.equal(list.length, 2, 'null 与空标题被过滤');
  assert.equal(list[0].weekday, 3, '数字字符串转数字');
  assert.equal(list[0].updatedAt, list[0].importedAt, '缺 updatedAt 用 importedAt 兜底');
  assert.equal(list[1].startTime, '', '缺时间清空');
});

test('normalizeCourses：重复导入的同内容记录按内容去重（随机 id 不同也合并）', () => {
  // 回归：旧版本导入用随机 UUID，同一课表导入 3 次在设备上堆出 3 份副本，
  // 网格里显示成"N 门重叠"。读入时按内容身份折叠为一条。
  const base = {title: '数据结构★', teacher: '韩玉艳', location: '西10-C125', weekday: 5, period: 5, endPeriod: 6, weeks: '1-12周', startTime: '', endTime: ''};
  const list = C.normalizeCourses([
    {...base, id: 'uuid-a', importedAt: 100, updatedAt: 100},
    {...base, id: 'uuid-b', importedAt: 200, updatedAt: 200},
    {...base, id: 'uuid-c', importedAt: 300, updatedAt: 300}
  ]);
  assert.equal(list.length, 1, '同内容三条折叠为一条');
  assert.equal(list[0].id, 'uuid-c', '保留更新时间最新的一条');
});

test('normalizeCourses：同标题不同星期/节次是真实不同记录，不合并', () => {
  const base = {title: '计算机网络★', teacher: '于承敏', location: '西10-C121', weeks: '1-16周'};
  const list = C.normalizeCourses([
    {...base, id: 'a', weekday: 1, period: 1, endPeriod: 2},
    {...base, id: 'b', weekday: 3, period: 1, endPeriod: 2},
    {...base, id: 'c', weekday: 3, period: 5, endPeriod: 6}
  ]);
  assert.equal(list.length, 3, '星期/节次不同不能当成重复');
});

test('mergeCourses：同 id 同内容跳过，内容变化则新者胜', () => {
  const local = [{id: 'c1', title: '高数', teacher: '', location: '', weekday: 1, startTime: '08:00', endTime: '', weeks: '', importedAt: 100, updatedAt: 100, reminderDismissed: false}];
  const incoming = [
    {...local[0], updatedAt: 100},                                     // 同内容 → 跳过
    {...local[0], teacher: '王老师', updatedAt: 200}                    // 内容变化且更新 → 覆盖
  ];
  const result = C.mergeCourses(local, incoming);
  assert.equal(result.added, 0);
  assert.equal(result.updated, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.courses[0].teacher, '王老师');
  assert.equal(result.courses.length, 1, '不堆叠重复');
});

test('mergeCourses：contentKey 含 period/endPeriod——节次变化不算"未变化"', () => {
  // 回归：原 contentKey 缺 period，重新导入改了节次会被当作未变化跳过，网格位置陈旧
  const local = [{id: 'c1', title: '高数', teacher: '', location: '', weekday: 1, startTime: '08:00', endTime: '', weeks: '', period: 1, endPeriod: 1, importedAt: 100, updatedAt: 100, reminderDismissed: false}];
  const incoming = [{...local[0], period: 3, endPeriod: 4, updatedAt: 200}];
  const result = C.mergeCourses(local, incoming);
  assert.equal(result.updated, 1, '节次变化应触发更新');
  assert.equal(result.courses[0].period, 3, '网格位置同步');
});

test('mergeCourses：incoming 更新更旧则保留本地', () => {
  const local = [{id: 'c1', title: '高数', teacher: '', location: '', weekday: 1, startTime: '08:00', endTime: '', weeks: '', importedAt: 500, updatedAt: 500, reminderDismissed: false}];
  const incoming = [{...local[0], teacher: '新老师', updatedAt: 100}];
  const result = C.mergeCourses(local, incoming);
  assert.equal(result.courses[0].teacher, '', '本地更新更旧，保留本地');
});

test('groupByWeekday：按星期分组排序，未标注排最后，组内按时间排序', () => {
  const list = [
    {id: 'a', title: '英语', weekday: 3, startTime: '10:00'},
    {id: 'b', title: '高数', weekday: 1, startTime: '08:00'},
    {id: 'c', title: '体育', weekday: 1, startTime: '14:00'},
    {id: 'd', title: '讲座', weekday: 0, startTime: '19:00'}
  ];
  const groups = C.groupByWeekday(list);
  assert.equal(groups.length, 3, '空分组被过滤');
  assert.equal(groups[0].weekday, 1, '周一在最前');
  assert.equal(groups[1].weekday, 3, '周三其次');
  assert.equal(groups[2].weekday, 0, '未标注星期最后');
  assert.deepEqual(groups[0].items.map(i => i.id), ['b', 'c'], '组内按开始时间排序');
  assert.equal(groups[2].label, '未标注星期');
});

test('searchCourses：命中标题/教师/地点，忽略大小写', () => {
  const list = [
    {id: 'a', title: '高等数学', teacher: '张老师', location: '教1-201', weekday: 1, startTime: '08:00', endTime: '', weeks: '', importedAt: 1, updatedAt: 1},
    {id: 'b', title: '大学英语', teacher: '李老师', location: '教2-105', weekday: 3, startTime: '10:00', endTime: '', weeks: '', importedAt: 1, updatedAt: 1}
  ];
  assert.equal(C.searchCourses(list, '数学').length, 1);
  assert.equal(C.searchCourses(list, '李老师').length, 1);
  assert.equal(C.searchCourses(list, '教2').length, 1);
  assert.equal(C.searchCourses(list, '').length, 2, '空关键词不过滤');
});

test('parseWeeks：单双周解析（1-16周(单) 只含单周，1-16周(双) 只含双周）', () => {
  const odd = C.parseWeeks('1-16周(单)');
  assert.ok(odd instanceof Set);
  assert.equal(odd.size, 8, '1-16 中单周共 8 个');
  assert.ok(odd.has(1) && odd.has(3) && odd.has(15));
  assert.ok(!odd.has(2) && !odd.has(16), '双周被排除');
  const even = C.parseWeeks('1-16周(双)');
  assert.equal(even.size, 8);
  assert.ok(even.has(2) && even.has(16));
  assert.ok(!even.has(1));
  const plain = C.parseWeeks('1-16周');
  assert.equal(plain.size, 16, '无单双标注视为全周');
});

test('isInWeek：单双周课只在对应周显示', () => {
  const oddCourse = {weeks: '1-16周(单)'};
  const evenCourse = {weeks: '1-16周(双)'};
  assert.equal(C.isInWeek(oddCourse, 3), true, '第 3 周（单周）有课');
  assert.equal(C.isInWeek(oddCourse, 4), false, '第 4 周（双周）无课');
  assert.equal(C.isInWeek(evenCourse, 4), true, '第 4 周（双周）有课');
  assert.equal(C.isInWeek(evenCourse, 3), false, '第 3 周（单周）无课');
  assert.equal(C.isInWeek({weeks: ''}, 5), true, '无周次信息视为全周');
});

test('weeksIntersect：单双周同节次不相交；周次区间相交才算冲突', () => {
  assert.equal(C.weeksIntersect({weeks: '1-16周(单)'}, {weeks: '1-16周(双)'}), false, '单周 vs 双周不相交');
  assert.equal(C.weeksIntersect({weeks: '1-16周(单)'}, {weeks: '1-16周'}), true, '单周是 1-16 的子集');
  assert.equal(C.weeksIntersect({weeks: '1-8周'}, {weeks: '9-16周'}), false, '前后不交');
  assert.equal(C.weeksIntersect({weeks: '1-8周'}, {weeks: '8-16周'}), true, '端点相接也算相交');
  assert.equal(C.weeksIntersect({weeks: ''}, {weeks: '9-16周'}), true, '无周次信息视为全周');
  assert.equal(C.weeksIntersect({weeks: '1-2周,4-16周'}, {weeks: '3周'}), false, '多段周次中缺第 3 周');
  assert.equal(C.weeksIntersect({weeks: '1-2周,4-16周'}, {weeks: '4周'}), true);
});

test('findConflicts：同节次单双周分班不误报，真重叠才报', () => {
  const base = {weekday: 1, period: 3, endPeriod: 4, teacher: '', location: ''};
  const odd = {...base, id: 'odd', title: '单周班', weeks: '1-16周(单)'};
  const even = {...base, id: 'even', title: '双周班', weeks: '1-16周(双)'};
  assert.equal(C.findConflicts([odd, even]).length, 0, '单双周分班同节次不是冲突');

  const overlap = {...base, id: 'full', title: '全周班', weeks: '1-16周'};
  const pairs = C.findConflicts([odd, even, overlap]);
  assert.equal(pairs.length, 2, '全周班与单周、双周各构成一个冲突');
  // 跨 vm realm 的数组原型不同，deepEqual 会误判；比较拼接后的字符串。
  const ids = pairs.map(([a, b]) => [a.id, b.id].sort().join('+')).sort().join(',');
  assert.equal(ids, 'even+full,full+odd');

  // 相邻节次不算冲突；不同天不算冲突；无节次（未排）不参与
  const adjacent = {...base, id: 'adj', title: '相邻', weeks: '1-16周', period: 5, endPeriod: 6};
  assert.equal(C.findConflicts([overlap, adjacent]).length, 0);
  const otherDay = {...overlap, id: 'day2', weekday: 2};
  assert.equal(C.findConflicts([overlap, otherDay]).length, 0);
  const noPeriod = {...overlap, id: 'np', period: 0, endPeriod: 0};
  assert.equal(C.findConflicts([overlap, noPeriod]).length, 0);
});

test('periodRangeLabel / daypartLabel：节次翻译成可读时段', () => {
  assert.equal(C.periodRangeLabel(1, 2), '第1-2节');
  assert.equal(C.periodRangeLabel(3, 3), '第3节');
  assert.equal(C.periodRangeLabel(5, 0), '第5节', '结束节次缺失按单节');
  assert.equal(C.periodRangeLabel(0, 0), '', '未排节次为空');
  assert.equal(C.daypartLabel(1), '上午');
  assert.equal(C.daypartLabel(4), '上午');
  assert.equal(C.daypartLabel(5), '下午');
  assert.equal(C.daypartLabel(8), '下午');
  assert.equal(C.daypartLabel(9), '晚上');
  assert.equal(C.daypartLabel(10), '晚上');
  assert.equal(C.daypartLabel(0), '');
});

test('courseDisplay：教务网格课（只有节次无钟点）也能给出可读安排', () => {
  // 真实导入形态：period=1/endPeriod=2，startTime 为空。
  const course = {title: '计算机网络★', teacher: '于承敏', location: '西10-C125', weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周', startTime: '', endTime: ''};
  const d = C.courseDisplay(course);
  assert.equal(d.periodLabel, '第1-2节');
  assert.equal(d.daypartLabel, '上午');
  assert.equal(d.timeLabel, '', '不虚构学校作息时间');
  assert.equal(d.locationLabel, '西10-C125');
  assert.equal(d.scheduleLabel, '周一 上午 第1-2节 · 1-16周 · 西10-C125');
});

test('courseDisplay：课程自带钟点时间优先，不借用同节次其他课的时间', () => {
  const course = {title: '讲座', location: '', weekday: 2, period: 9, endPeriod: 10, startTime: '19:00', endTime: '20:40'};
  const hint = {9: {start: '18:30', end: '20:00'}};
  const d = C.courseDisplay(course, hint);
  assert.equal(d.timeLabel, '19:00-20:40');
  assert.equal(d.locationLabel, '未标注');
  assert.equal(d.scheduleLabel, '周二 晚上 第9-10节 19:00-20:40');
});

test('courseDisplay：同节次其他课带时间时作为参考，实践课无排课信息有兜底', () => {
  const grid = {title: '数据结构★', location: '西10-C125', weekday: 4, period: 1, endPeriod: 2, startTime: '', endTime: ''};
  const withTime = {title: '大学英语', weekday: 2, period: 1, endPeriod: 2, startTime: '08:00', endTime: '09:40'};
  const map = C.periodTimeMap([grid, withTime]);
  assert.equal(C.courseDisplay(grid, map).timeLabel, '08:00-09:40', '同节次有真实时间可借用');
  const practice = {title: '数据结构课程设计', teacher: '马鸣啸', location: '', weekday: 0, period: 0, endPeriod: 0, weeks: '1-18周'};
  const d = C.courseDisplay(practice);
  assert.equal(d.periodLabel, '');
  assert.equal(d.locationLabel, '未标注');
  assert.equal(d.scheduleLabel, '未排上课时间 · 1-18周', '没有排课信息时不编造星期/节次');
});

test('weekTimetable：按周次过滤、只含有节次课程、组内按节次排序', () => {
  const list = [
    {id: 'a', title: 'A', weekday: 1, period: 5, endPeriod: 6, weeks: '1-16周'},
    {id: 'b', title: 'B', weekday: 1, period: 1, endPeriod: 2, weeks: '1-16周'},
    {id: 'c', title: 'C', weekday: 1, period: 3, endPeriod: 4, weeks: '1-16周(双)'},
    {id: 'd', title: 'D', weekday: 3, period: 1, endPeriod: 2, weeks: '1-16周'},
    {id: 'e', title: 'E', weekday: 2, period: 1, endPeriod: 2, weeks: '17-18周'},
    {id: 'f', title: '实践课', weekday: 0, period: 0, endPeriod: 0, weeks: '1-18周'}
  ];
  const week3 = C.weekTimetable(list, 3);
  assert.deepEqual(week3.map(g => g.weekday).join(','), '1,3', '第 3 周只有周一和周三有课');
  assert.deepEqual(week3[0].items.map(i => i.id).join(','), 'b,a', '周一按节次排序，双周课 C 不出现');
  assert.equal(week3[0].label, '周一');
  const week4 = C.weekTimetable(list, 4);
  assert.deepEqual(week4[0].items.map(i => i.id).join(','), 'b,c,a', '第 4 周双周课 C 出现');
  assert.equal(week4.some(g => g.items.some(i => i.id === 'f')), false, '无节次课程不进周课表');
  const unknown = C.weekTimetable(list, 0);
  assert.deepEqual(unknown.map(g => g.weekday).join(','), '1,2,3', '周次未知时不过滤（宁可多列）');
});
