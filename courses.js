(() => {
  'use strict';
  // 课程数据层：纯函数，便于单测（无 DOM/localStorage 依赖）。
  // Course = { id, title, teacher, location, weekday(1-7, 0=未标注), startTime, endTime, weeks, importedAt, updatedAt, reminderDismissed }
  // 课程与任务分离存储：课表页展示周期课程，提醒任务由 app.js 按周期滚动生成。
  const uid = () => (globalThis.crypto?.randomUUID?.() || `c${Date.now()}${Math.random().toString(16).slice(2)}`);

  // 字段归一化单点：normalizeCourses 与 createCourse 共用，避免双份漂移。
  // partial=true 时只规范已有字段（导入解析结果），缺字段补默认值而非报错。
  function normalizeFields(raw, {partial = false} = {}) {
    const title = String(raw?.title || '').trim();
    if (!title) return null;
    const importedAt = Number.isFinite(raw?.importedAt) ? raw.importedAt : Date.now();
    return {
      id: String(raw?.id || uid()),
      title: title.slice(0, 120),
      teacher: String(raw?.teacher || '').slice(0, 60),
      location: String(raw?.location || '').slice(0, 60),
      weekday: Number.isFinite(Number(raw?.weekday)) ? Math.min(7, Math.max(0, Math.round(Number(raw.weekday)))) : 0,
      startTime: /^\d{2}:\d{2}$/.test(raw?.startTime || '') ? raw.startTime : '',
      endTime: /^\d{2}:\d{2}$/.test(raw?.endTime || '') ? raw.endTime : '',
      weeks: String(raw?.weeks || '').slice(0, 30),
      period: Number.isFinite(Number(raw?.period)) ? Math.min(20, Math.max(0, Math.round(Number(raw.period)))) : 0,
      endPeriod: Number.isFinite(Number(raw?.endPeriod)) ? Math.min(20, Math.max(0, Math.round(Number(raw.endPeriod)))) : 0,
      importedAt,
      updatedAt: partial && Number.isFinite(raw?.updatedAt) ? raw.updatedAt : importedAt,
      reminderDismissed: raw?.reminderDismissed === true
    };
  }

  function normalizeCourses(list) {
    if (!Array.isArray(list)) return [];
    return dedupeCourses(list.filter(item => item && typeof item === 'object' && String(item.title || '').trim())
      .map(item => normalizeFields(item, {partial: true}))
      .filter(Boolean));
  }

  // 内容身份键：与 course-import.js 的课程身份一致（标题/星期/教师/地点/周次/节次）。
  // 不含 id——重复导入产生的新 id 旧记录靠内容识别，否则每次导入都堆叠出一份。
  function contentIdentity(course) {
    return [course.title, course.weekday, course.teacher, course.location, course.weeks, course.period, course.endPeriod].join('|');
  }

  // 同内容多条记录只留信息最完整、更新时间最新的一条（清理重复导入留下的脏数据）。
  function dedupeCourses(list) {
    const byKey = new Map();
    const order = [];
    const score = course => (course.startTime ? 1 : 0) + (course.period > 0 ? 1 : 0) + (course.endPeriod > 0 ? 1 : 0);
    for (const course of list) {
      const key = contentIdentity(course);
      const existing = byKey.get(key);
      if (!existing) { byKey.set(key, course); order.push(key); continue; }
      if (score(course) > score(existing) || (score(course) === score(existing) && stampOf(course) >= stampOf(existing))) {
        byKey.set(key, course);
      }
    }
    return order.map(key => byKey.get(key));
  }

  function createCourse(raw, now = Date.now()) {
    const normalized = normalizeFields(raw);
    if (!normalized) return null;
    normalized.importedAt = now;
    normalized.updatedAt = now;
    normalized.reminderDismissed = false;
    return normalized;
  }

  function deleteCourse(list, id) {
    return list.filter(item => item.id !== id);
  }

  function stampOf(item) {
    return Number.isFinite(item.updatedAt) ? item.updatedAt : (Number.isFinite(item.importedAt) ? item.importedAt : 0);
  }

  // 「新者胜」合并：同 id 内容相同算跳过；课程导入重复执行时不会重复堆叠。
  function mergeCourses(local, incoming) {
    const byId = new Map(local.map(item => [String(item.id), item]));
    const added = [];
    const updatedIds = new Set();
    let skipped = 0;
    const contentKey = item => JSON.stringify([item.title, item.teacher, item.location, item.weekday, item.startTime, item.endTime, item.weeks, item.period, item.endPeriod]);
    for (const item of incoming) {
      const id = String(item.id);
      const current = byId.get(id);
      if (!current) { byId.set(id, item); added.push(item); continue; }
      if (contentKey(current) === contentKey(item)) { skipped += 1; continue; }
      if (stampOf(item) > stampOf(current)) { byId.set(id, item); updatedIds.add(id); }
      else skipped += 1;
    }
    const kept = local.map(item => updatedIds.has(String(item.id)) ? byId.get(String(item.id)) : item);
    return {courses: [...added, ...kept], added: added.length, updated: updatedIds.size, skipped};
  }

  function searchCourses(list, keyword) {
    const q = String(keyword || '').trim().toLocaleLowerCase();
    if (!q) return list;
    return list.filter(item =>
      `${item.title} ${item.teacher} ${item.location}`.toLocaleLowerCase().includes(q));
  }

  /** 解析周次文本（"1-16周" / "1-16周(单)" / "2-16周(双)" / "单周"）→ 1~20 的集合；无法解析返回 null（表示全周）。 */
  function parseWeeks(text) {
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
        const from = Number(range[1]), to = Number(range[2]);
        for (let w = from; w <= to && w <= 20; w++) {
          if ((oddOnly && w % 2 === 0) || (evenOnly && w % 2 === 1)) continue;
          weeks.add(w);
        }
        continue;
      }
      const single = part.match(/^(\d+)$/);
      if (single) {
        const w = Number(single[1]);
        if ((oddOnly && w % 2 === 0) || (evenOnly && w % 2 === 1)) continue;
        weeks.add(w);
      }
    }
    return weeks.size ? weeks : null;
  }

  /** 该课程是否在指定周（参考项目 isInWeek 模式）：无周次信息视为全周。 */
  function isInWeek(course, week) {
    const weeks = parseWeeks(course.weeks);
    return !weeks || weeks.has(week);
  }

  /**
   * 两门课的周次是否相交：任一为全周（无法解析）视为相交。
   * 冲突检测用——单双周分班的两门课同节次但周次不相交时并不是真冲突。
   */
  function weeksIntersect(a, b) {
    const weeksA = parseWeeks(a?.weeks);
    const weeksB = parseWeeks(b?.weeks);
    if (!weeksA || !weeksB) return true;
    for (const week of weeksA) if (weeksB.has(week)) return true;
    return false;
  }

  /**
   * 时间冲突检测：同星期 + 节次区间相交 + 周次集合相交 = 冲突。
   * 返回 [a, b] 对数组。导入预览与课程数据层共用同一判定，避免两处口径漂移。
   */
  function findConflicts(list) {
    const conflicts = [];
    const byDay = [1, 2, 3, 4, 5, 6, 7].map(weekday =>
      list.filter(item => item.weekday === weekday && item.period > 0)
        .sort((a, b) => a.period - b.period));
    for (const dayCourses of byDay) {
      for (let i = 0; i < dayCourses.length; i++) {
        for (let j = i + 1; j < dayCourses.length; j++) {
          const a = dayCourses[i], b = dayCourses[j];
          if (b.period > (a.endPeriod || a.period)) break; // 已排序，提前退出
          if (!weeksIntersect(a, b)) continue;
          conflicts.push([a, b]);
        }
      }
    }
    return conflicts;
  }

  // ── 可读展示（AppFunction / 详情页共用）──────────────────────
  // 教务网格只给节次号（1~10），没有钟点时间。这里把节次翻译成学生看得懂的
  // "上午/下午/晚上 + 第X-Y节"；钟点时间只在课程本身带时间、或同列表其他课程
  // 能为该节次提供时间线索时输出——不虚构学校作息表（各校上课时间不同）。
  const DAYPARTS = [[1, 4, '上午'], [5, 8, '下午'], [9, 10, '晚上']];

  /** 节次 → 时段标签（1-4 上午 / 5-8 下午 / 9-10 晚上）；未知返回空串。 */
  function daypartLabel(period) {
    const p = Number(period) || 0;
    if (p <= 0) return '';
    const found = DAYPARTS.find(([from, to]) => p >= from && p <= to);
    return found ? found[2] : '';
  }

  /** 节次区间 → "第1-2节" / "第3节"；未排节次返回空串。 */
  function periodRangeLabel(period, endPeriod) {
    const start = Number(period) || 0;
    if (start <= 0) return '';
    const end = Math.max(start, Number(endPeriod) || start);
    return end > start ? `第${start}-${end}节` : `第${start}节`;
  }

  /**
   * 从课程列表推导节次→钟点时间映射（同节次取最早开始、最晚结束）。
   * 与课表网格（app.js renderCourses）的推导口径一致：只有真实带时间的课程才参与。
   */
  function periodTimeMap(list) {
    const map = {};
    for (const course of Array.isArray(list) ? list : []) {
      const period = Number(course?.period) || 0;
      const start = /^\d{2}:\d{2}$/.test(course?.startTime || '') ? course.startTime : '';
      if (period <= 0 || !start) continue;
      const end = /^\d{2}:\d{2}$/.test(course?.endTime || '') ? course.endTime : '';
      if (!map[period] || start < map[period].start) map[period] = {start, end};
    }
    return map;
  }

  /**
   * 课程的可读展示字段（供 AppFunction 返回给系统级 AI）：
   * {periodLabel, daypartLabel, timeLabel, scheduleLabel, locationLabel}。
   * scheduleLabel 是一句可直接朗读的安排，如
   * "周一 上午 第1-2节 08:00-09:40 · 1-16周 · 西10-C125"。
   */
  function courseDisplay(course, periodTimes = {}) {
    const period = Number(course?.period) || 0;
    const periodLabel = periodRangeLabel(period, course?.endPeriod);
    const daypart = daypartLabel(period);
    const ownStart = /^\d{2}:\d{2}$/.test(course?.startTime || '') ? course.startTime : '';
    const ownEnd = /^\d{2}:\d{2}$/.test(course?.endTime || '') ? course.endTime : '';
    const hint = periodTimes[period] || null;
    const start = ownStart || (hint ? hint.start : '');
    // 自带开始时间时不再借用同节次其他课的时间，避免拼出不存在的区间。
    const end = ownStart ? ownEnd : (hint ? hint.end : '');
    const timeLabel = start ? (end ? `${start}-${end}` : start) : '';
    const weekdayLabels = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const weekdayLabel = weekdayLabels[Number(course?.weekday) || 0] || '';
    const whenPart = [weekdayLabel, daypart, periodLabel, timeLabel].filter(Boolean).join(' ') || '未排上课时间';
    const location = String(course?.location || '').trim();
    return {
      periodLabel,
      daypartLabel: daypart,
      timeLabel,
      scheduleLabel: [whenPart, String(course?.weeks || '').trim(), location].filter(Boolean).join(' · '),
      locationLabel: location || '未标注'
    };
  }

  /**
   * 某周的课表视图：[{weekday, label, items}]，只含有星期和节次的课程，
   * 组内按节次排序（与网格从上到下一致），空天被过滤。
   * 供 AppFunctions 的 getWeekTimetable 使用——与 groupByWeekday 的区别是：
   * 这里按周次过滤并排除"未排节次"课程，语义是"这一周实际要上的课"。
   */
  function weekTimetable(list, week) {
    const labels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    // week <= 0 表示学期周次未知：不过滤，宁可多列也不把课漏掉（与 expandCourseTasks 同一原则）。
    const inWeek = item => !(week > 0) || isInWeek(item, week);
    return [1, 2, 3, 4, 5, 6, 7].map(weekday => ({
      weekday,
      label: labels[weekday - 1],
      items: list.filter(item => item.weekday === weekday && item.period > 0 && inWeek(item))
        .sort((a, b) => a.period - b.period || (a.endPeriod || a.period) - (b.endPeriod || b.period))
    })).filter(group => group.items.length > 0);
  }

  /** 按星期分组：[{weekday, label, items}]，周一~周日在前，未标注星期的排最后；组内按开始时间排序。空分组被过滤。 */
  function groupByWeekday(list) {
    const labels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const groups = [1, 2, 3, 4, 5, 6, 7].map(weekday => ({
      weekday, label: labels[weekday - 1],
      items: list.filter(item => item.weekday === weekday)
    })).filter(group => group.items.length > 0);
    const unassigned = list.filter(item => item.weekday === 0);
    if (unassigned.length) groups.push({weekday: 0, label: '未标注星期', items: unassigned});
    for (const group of groups) {
      group.items = group.items.slice().sort((a, b) =>
        (a.startTime || '99:99').localeCompare(b.startTime || '99:99'));
    }
    return groups;
  }

  window.ShixuCourses = {normalizeCourses, createCourse, deleteCourse, mergeCourses, searchCourses, groupByWeekday, weekTimetable, parseWeeks, isInWeek, weeksIntersect, findConflicts, daypartLabel, periodRangeLabel, periodTimeMap, courseDisplay};
})();
