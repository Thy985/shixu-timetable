/**
 * 真实教务系统 fixture 集成测试（tests/fixtures/jwxt-page.html）。
 * 端到端：真实 HTML → DOM shim → parseCourseHtml → 断言课程字段。
 * Ground truth 来自 fixture 本身（18 个 timetable_con：12 个独占格 + 3 个叠放格各 2 门）。
 * 跑法：node --test tests/course-fixture.test.js
 * 更新 fixture：node tests/fixtures/pull-fixture.cjs（真机抓取，一次性）
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const api = require('../course-import.js');

const fixturePath = path.join(__dirname, 'fixtures', 'jwxt-page.html');
const hasFixture = fs.existsSync(fixturePath);

/**
 * 针对真实结构（kbgrid_table 网格 + kblist_table 明细）的最小 DOM shim。
 * 只实现 parseGridTimetable 用到的 API 面：querySelectorAll('table'/'span.time'/'td.td_wrap'/'p'/'.timetable_con')、
 * querySelector('.timetable_con'/'.title'/'[title]')、getAttribute、textContent。
 */
function shimDocument(html) {
  const tables = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/g;
  let tm;
  while ((tm = tableRe.exec(html))) tables.push(tm[1]);

  function stripTags(s) { return s.replace(/<[^>]+>/g, '').trim(); }

  function makeSpanTime(body) {
    const spans = [];
    const re = /<span class="time">([^<]*)<\/span>/g;
    let m;
    while ((m = re.exec(body))) spans.push({textContent: m[1]});
    return spans;
  }
  function makeTdWrap(body) {
    const cells = [];
    // 真实页面属性顺序：<td rowspan="N" id="节-列" class="td_wrap">。
    // 正则按属性名独立捕获，不依赖顺序。
    const re = /<td\b(?=[^>]*class="td_wrap")([^>]*)>([\s\S]*?)<\/td>/g;
    let m;
    while ((m = re.exec(body))) {
      const attrs = {};
      const idMatch = m[1].match(/id="(\d+)-(\d+)"/);
      const rowspanMatch = m[1].match(/rowspan="(\d+)"/);
      if (idMatch) attrs.id = `${idMatch[1]}-${idMatch[2]}`;
      if (rowspanMatch) attrs.rowspan = rowspanMatch[1];
      if (attrs.id) cells.push(makeCell(m[2], attrs));
    }
    return cells;
  }
  // 一个 td 里可能叠放多个 .timetable_con（调课/分班），按 <div> 配对扫描切分。
  function splitCons(body) {
    const blocks = [];
    let i = 0;
    while ((i = body.indexOf('class="timetable_con', i)) !== -1) {
      const start = body.lastIndexOf('<div', i);
      let depth = 0;
      let j = start;
      while (j < body.length) {
        if (body.startsWith('<div', j)) { depth++; j += 4; continue; }
        if (body.startsWith('</div', j)) { depth--; j += 5; if (depth === 0) break; continue; }
        j++;
      }
      blocks.push(body.slice(start, j));
      i = j;
    }
    return blocks;
  }
  function makeCon(block) {
    // 标题节点两种写法：<span class="title"> 与 <u class="title showJxbtkjl">。
    const titleMatch = block.match(/<span class="title">([\s\S]*?)<\/span>/)
      || block.match(/<u class="title[^"]*"[^>]*>([\s\S]*?)<\/u>/);
    const paragraphs = [];
    const pRe = /<p>([\s\S]*?)<\/p>/g;
    let pm;
    while ((pm = pRe.exec(block))) {
      // 内层 span[title="标签"]；文本在 font 里，含 glyphicon 私有区字符。
      const labelMatch = pm[1].match(/<span[^>]*title="([^"]*)"/);
      const text = pm[1]
        .replace(/<[^>]+>/g, '')
        .replace(/[-]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      paragraphs.push({
        querySelector: () => labelMatch ? {getAttribute: () => labelMatch[1]} : null,
        getAttribute: () => labelMatch ? labelMatch[1] : null,
        textContent: text
      });
    }
    return {
      querySelector: sel => sel === '.title' ? {textContent: titleMatch ? stripTags(titleMatch[1]) : ''} : null,
      querySelectorAll: sel => sel === 'p' ? paragraphs : []
    };
  }
  function makeCell(body, attrs) {
    const cons = splitCons(body).map(makeCon);
    return {
      id: attrs.id,
      getAttribute: name => name === 'rowspan' ? (attrs.rowspan || null) : null,
      querySelector: sel => sel === '.timetable_con' ? (cons[0] || null) : null,
      querySelectorAll: sel => sel === '.timetable_con' ? cons : []
    };
  }

  // 表格底部"实践课程"行是普通 td[colspan]，parsePracticeCourses 按 td 取文本。
  function makeTdTexts(body) {
    const cells = [];
    const re = /<td\b[^>]*>([\s\S]*?)<\/td>/g;
    let m;
    while ((m = re.exec(body))) cells.push({textContent: stripTags(m[1])});
    return cells;
  }

  return {
    querySelectorAll: sel => {
      if (sel === 'table') return tables.map(body => ({
        querySelectorAll: sel2 => {
          if (sel2 === 'span.time') return makeSpanTime(body);
          if (sel2 === 'td.td_wrap') return makeTdWrap(body);
          if (sel2 === 'td') return makeTdTexts(body);
          return [];
        }
      }));
      return [];
    }
  };
}

const html = hasFixture ? fs.readFileSync(fixturePath, 'utf8') : '';
const parsed = html ? api.parseCourseHtml(html, shimDocument(html)) : [];

const gridCourses = parsed.filter(c => c.weekday >= 1 && c.weekday <= 7);
const practiceCourses = parsed.filter(c => c.weekday === 0);

test('【绿】fixture 集成：真实 HTML 解析出全部课程', {skip: !hasFixture}, () => {
  // fixture 共 18 个 .timetable_con（3 个叠放格：5-3、1-9、2-9）。
  assert.equal(gridCourses.length, 18, `网格应解析出 18 门课程，实际 ${gridCourses.length}`);
});

test('【绿】fixture 集成：实践课程行（; 分隔多门课）不丢失', {skip: !hasFixture}, () => {
  // 底部"实践课程：A(共18周)/1-18周;B(共18周)/1-18周;"是 td[colspan]，不是 td_wrap；
  // 旧实现整行丢弃，两门课程设计课在课表里看不到。
  assert.equal(practiceCourses.length, 2, `实践课程应有 2 门，实际: ${practiceCourses.map(c => c.title).join(',')}`);
  const byTitle = new Map(practiceCourses.map(c => [c.title, c]));
  const ds = byTitle.get('数据结构课程设计（课程设计）');
  assert.ok(ds, '数据结构课程设计应被解析');
  assert.equal(ds.teacher, '马鸣啸');
  assert.equal(ds.weeks, '1-18周');
  const net = byTitle.get('计算机网络课程设计（课程设计）');
  assert.ok(net, '计算机网络课程设计应被解析');
  assert.equal(net.teacher, '于承敏');
  assert.equal(net.weeks, '1-18周');
});

test('【绿】fixture 集成：ground truth 课程字段', {skip: !hasFixture}, () => {
  const byTitle = {};
  for (const c of parsed) (byTitle[c.title] = byTitle[c.title] || []).push(c);
  // ground truth：标题 → weekday/period/endPeriod/teacher/location/weeks
  // td id="星期-时段行"（真机验证语义）：首段=星期（1~7），次段=时段行号，
  // 节次优先取单元格文本 "(3-4节)"。
  const expectations = [
    ['计算机网络★', 1, 1, 2, '于承敏', '西10-C125', '1-16周'],
    ['计算机网络★', 3, 1, 2, '于承敏', '西10-C121', '2-16周(双)'],
    ['数据结构★', 4, 1, 2, '韩玉艳', '西10-C125', '1-12周'],
    ['毛泽东思想和中国特色社会主义理论体系概论★', 5, 1, 2, '马凯', '西10-C124', '1-16周'],
    ['公共体育（排球1）★', 1, 3, 4, '彭鑫', '西校区南排球场', '1-18周'],
    ['Web前端技术（上机）◇', 3, 3, 4, '王存刚', '综合实验楼A405', '1-16周'],
    ['Web前端技术（上机）◇', 5, 3, 4, '王存刚', '综合实验楼A405', '1-15周(单)'],
    ['线性代数★', 5, 3, 4, '任晓慧', '西10-C121', '2-16周(双)'],
    ['【调】马克思主义基本原理★', 1, 5, 6, '张赞民', '西10-C120', '1-2周,4-16周'],
    ['大学英语（三）★', 2, 5, 6, '闫咏梅', '西8-413', '1-16周'],
    ['线性代数★', 3, 5, 6, '任晓慧', '西10-C125', '1-16周'],
    ['数据结构★', 5, 5, 6, '韩玉艳', '西10-C125', '1-12周'],
    ['计算机组成原理★', 3, 7, 8, '张民', '西10-C121', '2-14周(双)'],
    ['计算机组成原理★', 1, 9, 10, '张民', '西10-C121', '1-15周'],
    ['【调】马克思主义基本原理★', 1, 9, 10, '张赞民', '西10-C120', '3周'],
    ['中国共产党历史★', 2, 9, 10, '董怀良', '西3-C121', '1-8周'],
    ['形势与政策（三）★', 2, 9, 10, '孟庆溥', '西11-C107', '14-17周'],
    ['地缘政治学★', 4, 9, 10, '于娜,康建军', '东4-C302', '1-16周']
  ];
  for (const [title, weekday, period, endPeriod, teacher, location, weeks] of expectations) {
    const matches = byTitle[title] || [];
    const c = matches.find(c => c.weekday === weekday && c.period === period);
    assert.ok(c, `${title} 应在周${weekday} 第${period}节（实际: ${matches.map(m => `w${m.weekday}@p${m.period}`).join(',')}）`);
    assert.equal(c.endPeriod, endPeriod, `${title} 结束节次`);
    assert.equal(c.teacher, teacher, `${title} 教师`);
    assert.equal(c.location, location, `${title} 地点`);
    assert.equal(c.weeks, weeks, `${title} 周次`);
  }
});

test('【绿】fixture 集成：网格课程全部落位（实践课程除外）', {skip: !hasFixture}, () => {
  // 实践课程行天然没有星期/节次（weekday=0/period=0），进课表"未排节次"列表；
  // 网格课程则必须有星期和节次，否则是解析缺陷。
  const zeroPeriod = gridCourses.filter(c => !(c.period > 0));
  assert.equal(zeroPeriod.length, 0, `不应有节次缺失的网格课程: ${zeroPeriod.map(c => c.title).join(', ')}`);
  assert.equal(practiceCourses.filter(c => c.period > 0).length, 0, '实践课程不应带节次');
});

test('【绿】fixture 集成：叠放格里的课不被丢弃', {skip: !hasFixture}, () => {
  // 回归：旧实现每格只取第一个 .timetable_con，形势与政策（三）/党史/计原/【调】马原 全被吞。
  const titles = new Set(parsed.map(c => `${c.title}|w${c.weekday}|p${c.period}`));
  assert.ok(titles.has('形势与政策（三）★|w2|p9'), '形势与政策（三）★ 应在周二 9-10 节');
  assert.ok(titles.has('中国共产党历史★|w2|p9'), '中国共产党历史★ 应在周二 9-10 节');
  assert.ok(titles.has('【调】马克思主义基本原理★|w1|p5'), '【调】马原★ 应在周一 5-6 节');
  assert.ok(titles.has('【调】马克思主义基本原理★|w1|p9'), '【调】马原★ 应在周一 9-10 节');
});

test('【绿】fixture 集成：多段周次完整保留', {skip: !hasFixture}, () => {
  // 回归：旧实现只取第一段，"1-2周,4-16周" 被截成 "1-2周"，第 3 周起马原消失。
  const marx = parsed.find(c => c.title === '【调】马克思主义基本原理★' && c.weekday === 1 && c.period === 5);
  assert.ok(marx, '应解析出周一 5-6 节的马原');
  assert.equal(marx.weeks, '1-2周,4-16周');
});

test('【绿】fixture 集成：课程按周次展开到今天/日程', {skip: !hasFixture}, () => {
  // 2026-11-02 是周一，作为学期第 1 周锚点；两周窗口覆盖第 1、2 周。
  const tasks = api.expandCourseTasks(parsed, '2026-11-02', 14, {termStartISO: '2026-11-02'});
  const onMonday1 = tasks.filter(t => t.date === '2026-11-02');
  assert.equal(onMonday1.length, 4, `第 1 周周一应有 4 门课，实际: ${onMonday1.map(t => t.title).join(',')}`);
  // 用户报告的缺陷：周一下午的马原要出现在日程里（第 1、2 周都在）。
  assert.ok(tasks.some(t => t.title === '【调】马克思主义基本原理★' && t.date === '2026-11-02' && t.note.includes('第5-6节')));
  assert.ok(tasks.some(t => t.title === '【调】马克思主义基本原理★' && t.date === '2026-11-09'));
  // 形势与政策（三）只有 14-17 周，两周窗口内不应出现。
  assert.equal(tasks.filter(t => t.title === '形势与政策（三）★').length, 0);
  // 双周课：第 1 周周五不排，第 2 周周五排。
  assert.ok(!tasks.some(t => t.title === '线性代数★' && t.date === '2026-11-06' && t.note.includes('第3-4节')));
  assert.ok(tasks.some(t => t.title === '线性代数★' && t.date === '2026-11-13' && t.note.includes('第3-4节')));
});

test('【绿】fixture 集成：单双周标注保留', {skip: !hasFixture}, () => {
  const oddEven = parsed.filter(c => /\(单\)|\(双\)/.test(c.weeks));
  assert.equal(oddEven.length, 4, `单双周课程应有 4 条，实际: ${oddEven.map(c => c.title + ':' + c.weeks).join(', ')}`);
  const dual = parsed.find(c => c.weeks === '2-14周(双)');
  assert.ok(dual, '计算机组成原理★ 应为 2-14周(双)');
});
