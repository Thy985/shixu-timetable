/**
 * 真实教务系统 fixture 集成测试（tests/fixtures/jwxt-page.html）。
 * 端到端：真实 HTML → DOM shim → parseCourseHtml → 断言课程字段。
 * Ground truth 来自真机导入日志（parsed=13 的那次成功导入）。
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
 * 只实现 parseGridTimetable 用到的 API 面：querySelectorAll('table'/'span.time'/'td.td_wrap'/'p')、
 * querySelector('.timetable_con'/'.title'/'[title]')、getAttribute、textContent。
 */
function shimDocument(html) {
  const tables = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/g;
  let tm;
  while ((tm = tableRe.exec(html))) tables.push(tm[1]);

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
  function makeCell(body, attrs) {
    const titleMatch = body.match(/<span class="title">([\s\S]*?)<\/span>/);
    const paragraphs = [];
    const pRe = /<p>([\s\S]*?)<\/p>/g;
    let pm;
    while ((pm = pRe.exec(body))) {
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
      id: attrs.id,
      getAttribute: name => name === 'rowspan' ? (attrs.rowspan || null) : null,
      querySelector: sel => sel === '.timetable_con' ? {
        querySelector: sel2 => sel2 === '.title' ? {textContent: titleMatch ? stripTags(titleMatch[1]) : ''} : null,
        querySelectorAll: sel2 => sel2 === 'p' ? paragraphs : []
      } : null,
      querySelectorAll: () => []
    };
  }
  function stripTags(s) { return s.replace(/<[^>]+>/g, '').trim(); }

  return {
    querySelectorAll: sel => {
      if (sel === 'table') return tables.map(body => ({
        querySelectorAll: sel2 => {
          if (sel2 === 'span.time') return makeSpanTime(body);
          if (sel2 === 'td.td_wrap') return makeTdWrap(body);
          return [];
        }
      }));
      return [];
    }
  };
}

const html = hasFixture ? fs.readFileSync(fixturePath, 'utf8') : '';
const parsed = html ? api.parseCourseHtml(html, shimDocument(html)) : [];

test('【绿】fixture 集成：真实 HTML 解析出全部课程', {skip: !hasFixture}, () => {
  assert.ok(parsed.length >= 10, `应解析出 ≥10 门课程，实际 ${parsed.length}`);
});

test('【绿】fixture 集成：ground truth 课程字段（真机日志核对）', {skip: !hasFixture}, () => {
  const byTitle = {};
  for (const c of parsed) (byTitle[c.title] = byTitle[c.title] || []).push(c);
  // ground truth（fixture 实际解析值，与真机导入日志一致）：
  // 标题 → weekday/period/teacher/location/weeks
  // td id="星期-时段行"（真机验证语义）：首段=星期（1~7），次段=时段行号，
  // 节次优先取单元格文本 "(3-4节)"。例：体育 id="1-3" → 周一第 3 节。
  const expectations = [
    ['计算机网络★', 1, 1, '于承敏', '西10-C125', '1-16周'],
    ['数据结构★', 4, 1, '韩玉艳', '西10-C125', '1-12周'],
    ['毛泽东思想和中国特色社会主义理论体系概论★', 5, 1, '马凯', '西10-C124', '1-16周'],
    ['公共体育（排球1）★', 1, 3, '彭鑫', '西校区南排球场', '1-18周'],
    ['Web前端技术（上机）◇', 3, 3, '王存刚', '综合实验楼A405', '1-16周'],
    ['大学英语（三）★', 2, 5, '闫咏梅', '西8-413', '1-16周'],
    ['线性代数★', 3, 5, '任晓慧', '西10-C125', '1-16周'],
    ['数据结构★', 5, 5, '韩玉艳', '西10-C125', '1-12周'],
    ['计算机组成原理★', 3, 7, '张民', '西10-C121', '2-14周(双)']
  ];
  for (const [title, weekday, period, teacher, location, weeks] of expectations) {
    const matches = byTitle[title] || [];
    assert.ok(matches.length >= 1, `fixture 应包含 ${title}（实际解析 ${parsed.length} 门）`);
    const c = matches.find(c => c.weekday === weekday && c.period === period);
    assert.ok(c, `${title} 应在周${weekday} 第${period}节（实际: ${matches.map(m => `w${m.weekday}@p${m.period}`).join(',')})`);
    assert.equal(c.teacher, teacher, `${title} 教师`);
    assert.equal(c.location, location, `${title} 地点`);
    assert.equal(c.weeks, weeks, `${title} 周次`);
  }
});

test('【绿】fixture 集成：全部课程落位星期网格（无 weekday=0）', {skip: !hasFixture}, () => {
  // id 语义修复（真机验证）：td id="星期-时段行"——所有课程（含"晚上"时段行的
  // 党史/地缘/计原）都能从 id 首段取到星期，不再有 weekday=0 课程落入"未排节次"。
  const gridCourses = parsed.filter(c => c.weekday >= 1 && c.weekday <= 7 && c.period > 0);
  assert.ok(gridCourses.length >= 10, `网格课程应 ≥10 门，实际 ${gridCourses.length}`);
  const zeroWeekday = parsed.filter(c => c.weekday === 0);
  assert.equal(zeroWeekday.length, 0, `不应有 weekday=0 的课程: ${zeroWeekday.map(c => c.title).join(', ')}`);
});

test('【绿】fixture 集成：单双周标注保留', {skip: !hasFixture}, () => {
  const oddEven = parsed.filter(c => /\(单\)|\(双\)/.test(c.weeks));
  assert.ok(oddEven.length >= 1, `应解析出单双周课程（${parsed.filter(c => /\(双\)/.test(c.weeks)).map(c => c.title + ':' + c.weeks).join(', ')}）`);
  const dual = parsed.find(c => c.weeks === '2-14周(双)');
  assert.ok(dual, '计算机组成原理★ 应为 2-14周(双)');
});
