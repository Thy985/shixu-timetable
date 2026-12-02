/* global window */
// 课表导入：把教务系统课表页的 HTML 解析成统一课程结构，再转成清单任务。
// 设计为纯函数模块：解析逻辑不依赖 DOM 全局状态，可被 node 单测直接加载。
(function (root) {
  'use strict';

  const WEEKDAYS = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
  const WEEKDAY_ALIASES = {
    '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7,
    'mon': 1, 'tue': 2, 'wed': 3, 'thu': 4, 'fri': 5, 'sat': 6, 'sun': 7
  };

  /**
   * 把教务系统课表 HTML 解析为课程数组。
   * 解析顺序：① 页面内嵌 JSON（window.__TIMETABLE__ 等常见变量）→ ② HTML 表格 → ③ 通用 class 元素。
   * 每门课产出 {title, teacher, location, weekday, startTime, endTime, weeks}。
   * @param {string} html 课表页 HTML
   * @param {Document|object} [doc] 可注入的文档替身（浏览器里由 createHtmlDocument(html) 构建）
   */
  function parseCourseHtml(html, doc) {
    if (!html) return [];
    const embedded = parseEmbeddedJson(html);
    if (embedded.length) return embedded;
    if (!doc) doc = createHtmlDocument(html);
    if (!doc) return [];
    // 网格课表（正方/青果风格）：课程在 td.td_wrap 网格单元格里，先于标准行表格尝试。
    const fromGrid = parseGridTimetable(doc);
    if (fromGrid.length) return fromGrid;
    // 明细表（ID/学号/课程名称/上课时间地点）不是周网格课表——其"上课时间地点"文本
    // 可提取星期，但无节次网格信息，解析价值低于网格表，仅在网格表失败时兜底。
    const fromTable = parseTables(doc);
    if (fromTable.length) return fromTable;
    return parseGenericElements(doc);
  }

  /** 浏览器环境构建真实 DOM；node 环境无 DOMParser 时返回 null。 */
  function createHtmlDocument(html) {
    if (typeof DOMParser === 'undefined') return null;
    try {
      return new DOMParser().parseFromString(html, 'text/html');
    } catch (_) { return null; }
  }

  /**
   * 网格课表解析（正方/青果风格）：课程在 td.td_wrap 网格单元格内。
   * 结构：td[id="节-列", rowspan=N] > .timetable_con > .title（课程名）+ 多个 p[title=节/周|上课地点|教师]。
   * 表头行 td.time 标注星期一~星期日，列号从表头推断；节次从 td id 首段取。
   */
  function parseGridTimetable(doc) {
    const courses = [];
    // 页面可能有多个 table（周网格课表 + 课程明细列表）：只解析带星期表头的 table。
    const tables = [...doc.querySelectorAll('table')];
    for (const table of tables) {
      const headerCells = [...table.querySelectorAll('span.time')].map(cell => cell.textContent.trim());
      // 列映射自愈：td id 的"列"从 1 开始；表头"星期一"所在位置即第 1 列基准。
      // 兼容两种表头：[时间段,节次,星期一...]（mondayIndex=2）与 [星期一...]（mondayIndex=0）。
      const mondayIndex = headerCells.findIndex(text => parseWeekday(text) === 1);
      if (mondayIndex === -1) continue; // 非周网格 table，跳过
      const weekdayByColumn = {};
      for (let column = 1; column <= 7; column++) {
        const headerText = headerCells[mondayIndex + column - 1];
        const weekday = parseWeekday(headerText);
        if (weekday > 0) weekdayByColumn[column] = weekday;
      }
      // 诊断已移除：真机定位完成后不再需要生产日志。
      // 网格表底部"实践课程"行（td[colspan] 里用 ; 分隔多门课，如课程设计）不是 td_wrap 单元格，
      // 旧实现整行丢弃。这类课没有星期/节次，按 weekday=0/period=0 收进"未排节次"。
      courses.push(...parsePracticeCourses(table));
      for (const cell of table.querySelectorAll('td.td_wrap')) {
        // 同一格可能叠放多门课（调课/分班）：真实页面一个 td 里有多个 .timetable_con，
        // 只取第一个会整条丢掉后面的课（如"形势与政策（三）"与"党史"同在周二 9-10 节）。
        const cons = typeof cell.querySelectorAll === 'function' ? [...cell.querySelectorAll('.timetable_con')] : [];
        if (!cons.length) {
          const single = cell.querySelector('.timetable_con');
          if (single) cons.push(single);
        }
        // 真实页面语义（真机验证）：td id="星期-时段行"——首段是星期（1~7），
        // 次段是时段行号；节次优先从单元格文本 "(3-4节)" 提取，失败时回退 id 次段。
        const parts = (cell.id || '').split('-').map(Number);
        const weekday = Number.isFinite(parts[0]) ? parts[0] : 0;
        for (const con of cons) {
          const titleNode = con.querySelector('.title');
          // .title 里是 <font color="blue">课程名</font>，textContent 直接取。
          // glyphicon 图标是私有区字符（U+E000~U+F8FF），标题里同样要清理。
          const title = titleNode?.textContent.replace(/[-]/g, '').trim();
          if (!title) continue;
          // 段落信息：教师 / 地点 / 节次周次文本。
          const paragraphs = [...con.querySelectorAll('p')].map(p => {
            // title 属性在内层 span 上（<p><span title="教师 ">…），优先取内层。
            const labeled = p.querySelector('[title]');
            const label = (labeled?.getAttribute('title') || p.getAttribute('title') || '').trim();
            // textContent 含 glyphicon 私有区字符（U+E000~U+F8FF），清理后才是真实文本（保留连字符，教室名如 西10-C125）。
            const text = p.textContent.replace(/[-]/g, '').replace(/\s+/g, ' ').trim();
            return {label, text};
          });
          const periodText = paragraphs.find(p => p.label.includes('节') && p.label.includes('周'))?.text || '';
          const location = paragraphs.find(p => p.label.includes('地点'))?.text || '';
          const teacher = paragraphs.find(p => p.label.includes('教师'))?.text || '';
          const periodMatch = periodText.match(/\((\d+)-(\d+)节\)/);
          const period = periodMatch ? Number(periodMatch[1]) : (Number.isFinite(parts[1]) ? parts[1] : 0);
          const endPeriod = periodMatch ? Number(periodMatch[2]) : period;
          courses.push({
            title,
            teacher: teacher.replace(/^\s+/, ''),
            location,
            weekday,
            startTime: '',
            endTime: '',
            weeks: parseGridWeeks(periodText),
            period: Number.isFinite(period) ? period : 0,
            endPeriod: Number.isFinite(endPeriod) ? endPeriod : (Number.isFinite(period) ? period : 0)
          });
        }
      }
    }
    return dedupeCourses(courses.filter(course => course.title));
  }

  /**
   * 网格表底部"实践课程"行 → 课程。该行是 td[colspan]，文本里用 ; 分隔多门课
   * （如"数据结构课程设计（课程设计）●马鸣啸(共18周)/1-18周;计算机网络课程设计…"）。
   * 这类课没有星期/节次，按 weekday=0/period=0 收进课表的"未排节次"列表。
   */
  function parsePracticeCourses(table) {
    const courses = [];
    const cells = typeof table.querySelectorAll === 'function' ? [...table.querySelectorAll('td')] : [];
    for (const cell of cells) {
      const text = String(cell.textContent || '');
      const marker = text.indexOf('实践课程');
      if (marker === -1) continue;
      const body = text.slice(marker + '实践课程'.length).replace(/^[：:]\s*/, '');
      // 分隔符兼容 ; 与 ；，空段（如结尾的 ";" 或手写的 ";;"）自然跳过。
      for (const segment of body.split(/[;；]/)) {
        const course = parsePracticeEntry(segment);
        if (course) courses.push(course);
      }
    }
    return courses;
  }

  /** "数据结构课程设计（课程设计）●马鸣啸(共18周)/1-18周" → 课程；无法识别返回 null。 */
  function parsePracticeEntry(segment) {
    let text = String(segment || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    // 周次在最后一个 "/" 之后；"(共 N 周)" 只是总周数说明，既不是标题也不是周次。
    const weeksMatch = text.match(/\/\s*([^/]*?)\s*$/);
    const weeksText = weeksMatch ? weeksMatch[1] : '';
    if (weeksMatch) text = text.slice(0, weeksMatch.index);
    const [head, ...rest] = text.split('●');
    const teacher = rest.length ? rest.join('●').replace(/\([^)]*\)/g, '').trim() : '';
    const title = head.replace(/\(共\s*\d+\s*周\)/g, '').trim();
    if (!title) return null;
    return {
      title,
      teacher,
      location: '',
      weekday: 0,
      startTime: '',
      endTime: '',
      weeks: parseGridWeeks(weeksText),
      period: 0,
      endPeriod: 0
    };
  }

  /**
   * 网格单元格周次文本 → 课程 weeks 字段。
   * 真实页面会出现多段周次（"(5-6节)1-2周,4-16周"、"1-5周,7周"）：旧实现只取第一段，
   * 马原被截成"1-2周"后第 3 周起整门课消失。这里保留全部段，去掉节次前缀。
   * @param {string} periodText 形如 "(5-6节)1-2周,4-16周"
   * @returns {string} 形如 "1-2周,4-16周"；无周次信息返回 ''
   */
  function parseGridWeeks(periodText) {
    const text = String(periodText || '');
    // 节次括号之后的部分才是周次；没有括号时退回全文（兼容 "(1-2节)1-16周" 之外的写法）。
    const afterPeriod = text.includes('节') ? text.slice(text.indexOf('节') + 1) : text;
    const segments = afterPeriod.match(/\d+(?:\s*[-–~]\s*\d+)?\s*周(?:\([^)]*\))?/g);
    if (!segments) return '';
    return segments.map(segment => segment.replace(/\s+/g, '')).join(',');
  }

  /**
   * 从文本中提取从 startIndex 开始的配对 JSON 值（数组或对象）。
   * 括号计数扫描，跳过字符串字面量内的括号——支持任意嵌套深度。
   * 非贪婪正则无法做到（"courses": [ {...}, {...} ] 会在第一个 ] 截断）。
   * @returns {string} 提取的 JSON 文本；无法配对时返回 ''
   */
  function extractJsonValue(text, startIndex) {
    const open = text[startIndex];
    if (open !== '[' && open !== '{') return '';
    const close = open === '[' ? ']' : '}';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIndex; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) return text.slice(startIndex, i + 1);
      }
    }
    return '';
  }

  /**
   * ① 内嵌 JSON：教务系统常把课表塞进 <script> 变量（如 window.__INITIAL_STATE__）。
   * 用 script 标签扫描 + 括号配对提取——非贪婪正则遇嵌套结构会截断。
   */
  function parseEmbeddedJson(html) {
    const courses = [];
    const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
    let scriptMatch;
    while ((scriptMatch = scriptRegex.exec(html)) !== null) {
      const body = scriptMatch[1];
      // 赋值目标 → JSON 值起点：window.__TIMETABLE__ = [ / window.__INITIAL_STATE__ = { / "courses": [
      const anchors = [
        {regex: /window\.__TIMETABLE__\s*=\s*(\[)/, openChar: '['},
        {regex: /window\.__INITIAL_STATE__\s*=\s*(\{)/, openChar: '{'},
        {regex: /"courses"\s*:\s*(\[)/, openChar: '['}
      ];
      for (const anchor of anchors) {
        const m = body.match(anchor.regex);
        if (!m) continue;
        const jsonText = extractJsonValue(body, m.index + m[0].length - 1);
        if (!jsonText) continue;
        let parsed;
        try { parsed = JSON.parse(jsonText); } catch (_) { continue; }
        const rows = Array.isArray(parsed) ? parsed : extractedCourses(parsed);
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          const course = normalizeEmbeddedCourse(row);
          if (course) courses.push(course);
        }
        if (courses.length) return courses;
      }
    }
    return courses;
  }

  function extractedCourses(state) {
    if (Array.isArray(state)) return state;
    for (const key of ['courses', 'courseList', 'kcmList', 'jxkmList', 'data', 'list']) {
      if (Array.isArray(state[key])) return state[key];
    }
    return [];
  }

  function normalizeEmbeddedCourse(row) {
    if (!row || typeof row !== 'object') return null;
    const title = pickString(row, ['kcmc', 'name', 'title', 'courseName', '课程名称', '课程名']);
    if (!title) return null;
    return {
      title,
      teacher: pickString(row, ['jsxm', 'teacher', 'js', '授课教师', '教师']),
      location: pickString(row, ['cdmc', 'location', 'address', '上课地点', '地点']),
      weekday: pickNumber(row, ['xqj', 'weekday', 'xq', 'day']) || 0,
      startTime: pickString(row, ['startTime', 'kssj', 'start', '上课时间']),
      endTime: pickString(row, ['endTime', 'jssj', 'end']),
      weeks: pickString(row, ['week', 'weeks', '周次'])
    };
  }

  function pickString(source, keys) {
    for (const key of keys) {
      const value = source[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (typeof value === 'number' && String(value).trim()) return String(value).trim();
    }
    return '';
  }

  function pickNumber(source, keys) {
    for (const key of keys) {
      const value = Number(source[key]);
      if (Number.isFinite(value) && value > 0) return value;
    }
    return 0;
  }

  /** ② HTML 表格：教务系统课表通常是 <table>，按表头/列序猜测字段。 */
  function parseTables(doc) {
    const courses = [];
    const tables = doc.querySelectorAll('table');
    for (const table of tables) {
      const rows = [...table.querySelectorAll('tr')];
      if (rows.length < 2) continue;
      const headerCells = [...rows[0].querySelectorAll('th,td')].map(cell => cell.textContent.trim());
      const columns = inferColumnRoles(headerCells);
      if (!columns) continue;
      for (const row of rows.slice(1)) {
        const cells = [...row.querySelectorAll('td')];
        if (cells.length < 2) continue;
        const course = columnToCourse(cells, columns);
        if (course) courses.push(course);
      }
    }
    return dedupeCourses(courses);
  }

  /** 按表头关键词推断每列角色；找不到明确表头时按常见默认列序（星期/时间/课程/教师/地点）兜底。 */
  function inferColumnRoles(headerCells) {
    const roles = new Array(headerCells.length).fill(null);
    headerCells.forEach((text, index) => {
      if (roles[index]) return;
      const lower = text.toLowerCase();
      if (/星期|周[一二三四五六日天]|星期[一二三四五六日天]|周次|week/i.test(text)) roles[index] = 'weekday';
      else if (/时间|第[一二三四五六七]节|节次|时间|period|time/i.test(text)) roles[index] = 'time';
      else if (/课程|课程名|名称|科目|course|name/i.test(text)) roles[index] = 'title';
      else if (/教师|老师|授课|teacher/i.test(text)) roles[index] = 'teacher';
      else if (/地点|位置|教室|楼|location|room/i.test(text)) roles[index] = 'location';
      else if (/empty|—|-/.test(lower) && !text.trim()) roles[index] = 'empty';
    });
    // 兜底：表头全空或全是无意义符号时，按教务系统最常见的列序猜测。
    if (roles.every(role => role === null || role === 'empty')) {
      return headerCells.map((_, index) => ['weekday', 'time', 'title', 'teacher', 'location'][index] || null);
    }
    return roles;
  }

  function columnToCourse(cells, columns) {
    const values = {};
    cells.forEach((cell, index) => {
      const role = columns[index];
      if (role && role !== 'empty') values[role] = cell.textContent.trim();
    });
    if (!values.title) return null;
    return {
      title: values.title,
      teacher: values.teacher || '',
      location: values.location || '',
      weekday: parseWeekday(values.weekday),
      startTime: parseTimeRange(values.time)[0] || '',
      endTime: parseTimeRange(values.time)[1] || '',
      weeks: ''
    };
  }

  /** ③ 通用元素：部分系统用 div.course / li.lesson 而非表格。 */
  function parseGenericElements(doc) {
    const courses = [];
    const elements = doc.querySelectorAll('[class*="course"], [class*="lesson"], [class*="class-item"], [class*="kcm"]');
    for (const element of elements) {
      const text = element.textContent.trim();
      if (text.length < 2) continue;
      const course = {
        title: element.dataset?.name || element.querySelector('.name, .title, .course-name')?.textContent.trim() || '',
        teacher: element.querySelector('.teacher, .js')?.textContent.trim() || '',
        location: element.querySelector('.location, .room, .address')?.textContent.trim() || '',
        weekday: parseWeekday(element.dataset?.weekday || element.querySelector('.weekday')?.textContent || ''),
        startTime: '',
        endTime: '',
        weeks: ''
      };
      if (!course.title) course.title = text.split(/\s{2,}|\n/)[0] || '';
      if (course.title) courses.push(course);
    }
    return dedupeCourses(courses);
  }

  /** "周一 08:00-09:40" / "1-16周 星期3" / "3" → 1~7；无法识别返回 0（表示无固定星期）。 */
  function parseWeekday(text) {
    if (!text) return 0;
    const match = text.match(/[一二三四五六日天]|mon|tue|wed|thu|fri|sat|sun/i);
    if (!match) {
      const number = Number(text);
      return number >= 1 && number <= 7 ? number : 0;
    }
    const key = match[0].toLowerCase();
    return WEEKDAY_ALIASES[key] || 0;
  }

  /** "08:00-09:40" / "1-2节" → ['08:00', '09:40']；只取第一个时间段。 */
  function parseTimeRange(text) {
    if (!text) return ['', ''];
    const match = text.match(/(\d{1,2}:\d{2})\s*[-–~至]\s*(\d{1,2}:\d{2})/);
    if (match) return [normalizeClock(match[1]), normalizeClock(match[2])];
    const single = text.match(/(\d{1,2}:\d{2})/);
    return single ? [normalizeClock(single[1]), ''] : ['', ''];
  }

  function normalizeClock(value) {
    const match = value.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return '';
  return `${String(match[1]).padStart(2, '0')}:${match[2]}`;
  }

  /**
   * 去重：同 title+星期+教师+地点视为同课（真实教务页常同时有周网格表和课程明细列表，
   * 同一门课两条记录——网格表无起止时间、明细表有时间，startTime 不同导致旧 key 漏去重）。
   * 信息更全的记录（有时间/有节次）胜出。不同班次（不同教师/地点）不误合并。
   */
  function dedupeCourses(courses) {
    const byKey = new Map();
    const result = [];
    for (const course of courses) {
      // key 含 weekday + 节次 + 周次：同一门课在同一天不同节次（如马原周一 5-6 节与 9-10 节）
      // 是真实两条记录。旧 key 不含节次，第二段会被当重复整条丢弃。
      // 假重叠（同课旧脏记录星期错）由导入合并时的清理逻辑处理（见 app.js）。
      const key = `${course.title}|${course.weekday}|${course.period}|${course.endPeriod}|${course.weeks}|${course.teacher}|${course.location}`;
      const existing = byKey.get(key);
      if (!existing) { byKey.set(key, course); result.push(course); continue; }
      const score = c => (c.startTime ? 1 : 0) + (c.period > 0 ? 1 : 0);
      if (score(course) > score(existing)) {
        byKey.set(key, course);
        result[result.indexOf(existing)] = course;
      }
    }
    return result;
  }

  /**
   * 课程 → 清单任务。日期取"下一个该星期几"（含今天），让导入的课出现在近期日程里；
   * 教师与地点写进备注。无固定星期的课程只导入到备注里的原始时间文本，不猜日期。
   */
  /** 确定性 id：同课程每次导入生成同一 id，重复导入按内容自动跳过。 */
  function stableCourseId(course) {
    // 课程身份与 courses.js contentIdentity 保持一致：标题+星期+教师+地点+周次+节次。
    // 含 weekday：同课不同班次（单双周分班）须保持不同 id；含节次：同一课程占两个时段是真实两条。
    const seed = [course.title, course.weekday, course.teacher, course.location, course.weeks, course.period, course.endPeriod].join('|');
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
    return `course-${Math.abs(hash).toString(36)}`;
  }

  function coursesToTasks(courses, todayISO) {
    return courses.flatMap(course => {
      if (course.weekday >= 1 && course.weekday <= 7) {
        const date = nextWeekdayDate(course.weekday, todayISO);
        const note = [course.teacher, course.location, course.weeks].filter(Boolean).join(' · ');
        return [{
          id: stableCourseId(course),
          title: course.title.slice(0, 120),
          note: note.slice(0, 300),
          date,
          time: course.startTime || '',
          category: '学习',
          priority: 'medium',
          done: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          source: 'course-import',
          recurring: true,
          courseWeekday: course.weekday
        }];
      }
      // 无固定星期：保留原始时间文本作为备注线索，日期留今天，避免丢数据。
      if (!course.title) return [];
      return [{
        id: stableCourseId(course),
        title: course.title.slice(0, 120),
        note: [course.teacher, course.location, course.startTime, course.weeks].filter(Boolean).join(' · ').slice(0, 300),
        date: todayISO,
        time: course.startTime || '',
        category: '学习',
        priority: 'medium',
        done: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'course-import'
      }];
    });
  }

  /** ISO 日期的星期几（1=周一…7=周日）。 */
  function isoWeekday(iso) {
    const day = new Date(`${iso}T12:00:00`).getDay();
    return day === 0 ? 7 : day;
  }

  /** 两个 ISO 日期相差的天数（to - from）。 */
  function diffDays(fromISO, toISOValue) {
    const from = new Date(`${fromISO}T12:00:00`);
    const to = new Date(`${toISOValue}T12:00:00`);
    return Math.round((to - from) / 86400000);
  }

  /**
   * 某日期属于学期第几周。
   * 有学期锚点（第 1 周周一）时按锚点精确计算；否则以"当前周 + 日期偏移"近似——
   * 周次过滤宁可近似也不能把课全滤掉（旧实现根本不过滤周次）。
   */
  function termWeekOf(iso, opts = {}) {
    if (opts.termStartISO) {
      const week = Math.floor(diffDays(opts.termStartISO, iso) / 7) + 1;
      return week >= 1 ? week : 0;
    }
    const anchorISO = opts.todayISO || iso;
    const baseWeek = Number(opts.termWeek) || 0;
    if (!baseWeek) return 0;
    return baseWeek + Math.floor(diffDays(anchorISO, iso) / 7);
  }

  /**
   * 按日期窗口把课程展开成每日任务（周课表 → 今天/日程）。
   * 与 coursesToTasks 的区别：后者每门课只生成"下一个该星期几"一条，导入后其余日期在
   * 今天/日程里看不到，手工新增/编辑的课更是完全没有任务；这里逐日展开并尊重周次。
   * 任务 id = 课程稳定 id + 日期，每天一条，完成状态按天独立。
   * @param {Array} courses 课程数组
   * @param {string} startISO 窗口第一天（通常是今天）
   * @param {number} days 窗口天数（默认 14）
   * @param {object} [opts] {termStartISO, termWeek, todayISO} 周次锚点
   * @returns {Array} 任务数组（含 source:'course-import'）
   */
  function expandCourseTasks(courses, startISO, days, opts = {}) {
    const total = Math.max(1, Math.min(31, Number(days) || 14));
    const list = Array.isArray(courses) ? courses : [];
    const result = [];
    for (let offset = 0; offset < total; offset++) {
      const date = addIsoDays(startISO, offset);
      const weekday = isoWeekday(date);
      const week = termWeekOf(date, opts);
      for (const course of list) {
        if (!(course && course.weekday >= 1 && course.weekday <= 7)) continue;
        if (course.weekday !== weekday) continue;
        const weeks = parseWeeksText(course.weeks);
        // 有周次且知道当前是第几周 → 按周过滤；任一缺失时不猜，宁可多显示也不丢课。
        if (weeks && week && !weeks.has(week)) continue;
        // 网格导入的课没有钟点时间，节次就是它的时间线索，放进备注让任务卡自己能读懂。
        const periodLabel = course.period > 0
          ? `第${course.period}${course.endPeriod && course.endPeriod !== course.period ? '-' + course.endPeriod : ''}节`
          : '';
        const note = [periodLabel, course.teacher, course.location, course.weeks].filter(Boolean).join(' · ');
        result.push({
          id: `${stableCourseId(course)}@${date}`,
          title: String(course.title || '').slice(0, 120),
          note: note.slice(0, 300),
          date,
          time: course.startTime || '',
          category: '学习',
          priority: 'medium',
          done: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          source: 'course-import',
          recurring: true,
          courseWeekday: course.weekday
        });
      }
    }
    return result;
  }

  /** 下一个 weekday（1=周一…7=周日）的 ISO 日期；当天若已过期则取下周。 */
  function nextWeekdayDate(weekday, todayISO) {
    const d = new Date(`${todayISO}T12:00:00`);
    const current = d.getDay() === 0 ? 7 : d.getDay();
    let diff = weekday - current;
    if (diff < 0) diff += 7;
    d.setDate(d.getDate() + diff);
    return toISO(d);
  }

  /**
   * 课表 → ICS 日历文本（开源社区通用适配器：课表导入日历的最低成本集成方式）。
   * 每个有固定星期 + 起止时间的课程，按周次展开为具体日期的 VEVENT
   * （单双周无法被 RRULE 精确表达，展开法是 wtlyu 等成熟转换器的通行做法）。
   * @param {Array} courseList 课程数组
   * @param {object} [opts] {termStartISO, totalWeeks} 学期锚点；缺省时从第一个周一反推
   * @returns {string} 完整 ICS 文档
   */
  function coursesToIcs(courseList, opts = {}) {
    const totalWeeks = Math.min(25, Math.max(1, Number(opts.totalWeeks) || 20));
    let termStart = opts.termStartISO;
    if (!termStart) {
      // 锚点反推：学期第 1 周从某个周一开始；用今天所在周的第 1 周近似（无锚点时宁可保守）。
      const anchor = new Date(`${todayIsoFallback()}T12:00:00`);
      anchor.setDate(anchor.getDate() - ((anchor.getDay() + 6) % 7));
      termStart = toISO(anchor);
    }
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0',
      'PRODID:-//Shixu//Timetable//CN',
      'CALSCALE:GREGORIAN'
    ];
    for (const course of courseList) {
      if (!(course.weekday >= 1 && course.weekday <= 7)) continue;
      if (!/^\d{2}:\d{2}$/.test(course.startTime || '')) continue;
      const [sh, sm] = course.startTime.split(':').map(Number);
      const em = course.endTime ? course.endTime.split(':').map(Number) : [sh + 2, 0];
      const durationMin = Math.max(30, (em[0] * 60 + em[1]) - (sh * 60 + sm));
      const weeks = parseWeeksText(course.weeks) || new Set(range1to(totalWeeks));
      for (let w = 1; w <= totalWeeks; w++) {
        if (!weeks.has(w)) continue;
        const date = addIsoDays(termStart, (w - 1) * 7 + (course.weekday - 1));
        lines.push(
          'BEGIN:VEVENT',
          `UID:${stableCourseId(course)}-w${w}@shixu`,
          `SUMMARY:${escapeIcsText(course.title)}`,
          course.location ? `LOCATION:${escapeIcsText(course.location)}` : '',
          course.teacher ? `DESCRIPTION:${escapeIcsText(`教师：${course.teacher} · 第${w}周`)}` : `DESCRIPTION:第${w}周`,
          `DTSTART;TZID=Asia/Shanghai:${date.replace(/-/g, '')}T${String(sh).padStart(2, '0')}${String(sm).padStart(2, '0')}00`,
          `DTEND;TZID=Asia/Shanghai:${date.replace(/-/g, '')}T${String(em[0]).padStart(2, '0')}${String(em[1]).padStart(2, '0')}00`,
          `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
          'END:VEVENT'
        );
      }
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  function escapeIcsText(value) {
    return String(value || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  function parseWeeksText(text) {
    // 复用 courses.js 的 parseWeeks 语义：返回 Set 或 null（全周）
    const cleaned = String(text || '').replace(/周/g, '');
    if (!cleaned) return null;
    const oddOnly = /单/.test(cleaned);
    const evenOnly = /双/.test(cleaned);
    const body = cleaned.replace(/\(.*?\)/g, '').replace(/[单双]/g, '');
    if (!body) return null;
    const weeks = new Set();
    for (const part of body.split(/[,\s]+/)) {
      const range = part.match(/^(\d+)\s*[-–~]\s*(\d+)$/);
      if (range) {
        for (let w = Number(range[1]); w <= Number(range[2]) && w <= 20; w++) {
          if ((oddOnly && w % 2 === 0) || (evenOnly && w % 2 === 1)) continue;
          weeks.add(w);
        }
      } else {
        const single = part.match(/^(\d+)$/);
        if (single) weeks.add(Number(single[1]));
      }
    }
    return weeks.size ? weeks : null;
  }

  function range1to(n) { const r = new Set(); for (let i = 1; i <= n; i++) r.add(i); return r; }

  function addIsoDays(iso, count) {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() + count);
    return toISO(d);
  }

  function todayIsoFallback() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /**
   * 周期提醒滚动：导入产生的 recurring 任务（courseWeekday=1..7）日期早于今天时，
   * 推到下一个该星期几；已完成的周期任务不滚动（用户已处理过），其余原样保留。
   * 纯函数：返回 {next, changed}，由调用方决定是否写回存储。
   */
  function rollRecurringTasks(list, todayIso) {
    let changed = false;
    const next = list.map(task => {
      if (!task || !task.recurring || task.done) return task;
      const day = Number(task.courseWeekday);
      if (!(day >= 1 && day <= 7)) return task;
      if (task.date >= todayIso) return task; // 未过期
      changed = true;
      return {...task, date: nextWeekdayDate(day, todayIso), done: false, completedAt: null, updatedAt: Date.now()};
    });
    return {next, changed};
  }

  function toISO(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  /** Android CourseImportActivity 回传入口：解析 HTML 并交给 Web 层导入桥。 */
  function receiveHtml(html) {
    try { console?.log?.('[Shixu] receiveHtml invoked, length=' + String(html || '').length); } catch (_) {}
    if (!root.ShixuCourseBridge || typeof root.ShixuCourseBridge.importHtml !== 'function') {
      try { console?.log?.('[Shixu] ERROR: ShixuCourseBridge missing'); } catch (_) {}
      return;
    }
    return root.ShixuCourseBridge.importHtml(html);
  }

  const api = {
    parseCourseHtml,
    coursesToTasks,
    expandCourseTasks,
    termWeekOf,
    rollRecurringTasks,
    coursesToIcs,
    parseWeekday,
    parseTimeRange,
    receiveHtml,
    stableCourseId, // 导入路径用它给课程分配确定性 id（app.js）
    // 暴露内部函数供单测断言
    _internal: { inferColumnRoles, dedupeCourses, stableCourseId, parseGridWeeks, parsePracticeCourses, parsePracticeEntry }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ShixuCourseImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
