/* global window */
// 周网格课表渲染（zhengfang-apk ScheduleScreen/TimetableLayout 语义 1:1 移植）。
// 纯函数模块：输入课程数组 + 当前周，输出完整网格 markup；app.js 与桌面预览页共用，
// 保证预览所见即所得。无 DOM 依赖，可被 node 单测直接加载。
(function (root) {
  'use strict';

  const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  // 课程色板：绿系为主（App 主色），辅以青/琥珀/陶土——同色系渐变而非彩虹撞色
  const COURSE_COLORS = ['#39785b', '#4a8f6d', '#2f6b8a', '#8f9a3e', '#b07a3c', '#5c8a7a', '#7a6a4a', '#4a7a8a'];
  const PERIOD_HEIGHT = 42; // 桌面每节次行高（与 styles.css .course-schedule 的默认 --period-height 一致）
  const PERIOD_GAP = 4;     // 桌面行间距（与 styles.css 的 row-gap 一致）
  // 可编辑网格至少铺到第 12 节：否则"本周只有第 1-2 节有课"时，
  // 第 3 节以后的空白格不存在，用户没法点按空白格补课。
  const MIN_GRID_PERIODS = 12;

  /**
   * 卡片能容纳的标题行数（span 节数 → 桌面/手机各几行 + 是否还放得下教师行）。
   * 原因：真机 WebView 157 不裁剪 overflow:hidden 的文字（已实测），长标题会画到下一行卡片上，
   * 看起来像"后面的课程压住前面的课程"。唯一可靠的截断是 -webkit-line-clamp，而它必须知道行数。
   * 依据：卡片高 = span×行高 + 间距；扣掉上下内边距、教师行与间隙，再除以标题行高。
   * 单节次卡片放不下"标题≥2 行 + 教师"时隐藏教师行，把空间让给标题（教师信息在详情页仍有）。
   */
  function chipLineBudget(span) {
    const s = Math.max(1, span);
    // 桌面：行高 42，间距 4，内边距 8×2，教师行 ~12 + 间隙 2，标题行高 11.5×1.4≈16.1
    const desktopWithTeacher = (s * PERIOD_HEIGHT + (s - 1) * PERIOD_GAP - 16 - 12 - 2) / 16.1;
    const desktopTitleOnly = (s * PERIOD_HEIGHT + (s - 1) * PERIOD_GAP - 16) / 16.1;
    // 手机：行高 46（媒体查询），间距 3，内边距 5×2，教师行 ~10.2 + 间隙 1，标题行高 10×1.25=12.5
    const mobileWithTeacher = (s * 46 + (s - 1) * 3 - 10 - 10.2 - 1) / 12.5;
    const mobileTitleOnly = (s * 46 + (s - 1) * 3 - 10) / 12.5;
    // 教师行只在标题仍能占 ≥2 行时保留，否则单节次卡片只剩一行字，信息量反而不如两行标题。
    const showTeacher = desktopWithTeacher >= 2 && mobileWithTeacher >= 2;
    return {
      desktop: Math.max(1, Math.floor(showTeacher ? desktopWithTeacher : desktopTitleOnly)),
      mobile: Math.max(1, Math.floor(showTeacher ? mobileWithTeacher : mobileTitleOnly)),
      showTeacher
    };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function courseColor(id) {
    let hash = 0;
    for (let i = 0; i < String(id).length; i++) hash = ((hash << 5) - hash + String(id).charCodeAt(i)) | 0;
    return COURSE_COLORS[Math.abs(hash) % COURSE_COLORS.length];
  }

  /**
   * 重叠课程分组（zhengfang scheduleOverlapGroups/timetableEntries 语义）：
   * 同星期内节次区间相交的课程归为一组——展示首门 + "N 门重叠 · 点按查看"，
   * 点按弹出组内课程列表。返回 {displayCourses, overlapGroups}。
   *
   * 分组按"连通分量"而不是只跟组首比较：A 1-2 节、B 2-3 节、C 3-4 节互相传递相交时
   * 旧实现（每门课只跟组首 course 比区间）会把 C 漏在组外，同一时段出现两组各自"重叠"。
   * 这里维护组的区间并集，新区间与并集相交就并入并扩展并集。
   */
  function groupOverlapCourses(withPeriod) {
    const overlapGroups = [];
    for (let day = 1; day <= 7; day++) {
      const dayCourses = withPeriod
        .filter(c => c.weekday === day)
        .sort((a, b) => a.period - b.period || (a.endPeriod || a.period) - (b.endPeriod || b.period));
      const remaining = [...dayCourses];
      while (remaining.length) {
        const group = [remaining.shift()];
        let groupStart = group[0].period;
        let groupEnd = group[0].endPeriod || group[0].period;
        let merged = true;
        while (merged) {
          merged = false;
          for (let i = 0; i < remaining.length; i++) {
            const other = remaining[i];
            const otherEnd = other.endPeriod || other.period;
            if (other.period <= groupEnd && otherEnd >= groupStart) {
              group.push(other);
              remaining.splice(i, 1);
              groupStart = Math.min(groupStart, other.period);
              groupEnd = Math.max(groupEnd, otherEnd);
              merged = true;
              i--;
            }
          }
        }
        if (group.length > 1) {
          const head = group[0];
          // 展示课合并组内信息：教师/地点去重拼接，避免“老师待定”误导
          const teachers = [...new Set(group.map(c => c.teacher).filter(Boolean))];
          const locations = [...new Set(group.map(c => c.location).filter(Boolean))];
          overlapGroups.push({
            display: {
              ...head,
              title: `${group.length} 门重叠 · 点按查看`,
              teacher: teachers.join(' / '),
              location: locations.join(' / ')
            },
            courses: group
          });
        }
      }
    }
    // 展示列表：重叠组首课程（带组数据）+ 未入组的 solo 课程。
    // grouped 同时含 solo（标记已处理）与重叠成员；排除的只有重叠成员——
    // solo 课程虽然进了 grouped，但仍要展示。
    const overlapMemberIds = new Set();
    for (const group of overlapGroups) for (const c of group.courses) overlapMemberIds.add(c.id);
    const displayCourses = [
      ...overlapGroups.map(g => ({...g.display, _group: g.courses.map(c => c.id)})),
      ...withPeriod.filter(c => !overlapMemberIds.has(c.id))
    ];
    return {displayCourses, overlapGroups};
  }

  /**
   * 生成周网格课表 markup（zhengfang TimetableLayout 语义还原）：
   * ① 本周过滤 isInWeek(weeks, courseWeek)（单双周课只在对应周）
   * ② 重叠课程分组显示
   * ③ 网格：时间列（节次号）+ 周一~周日列；卡片按 (startPeriod, day) 定位，
   *    高度 = duration(节数) × PERIOD_HEIGHT（grid-row span 等价实现）
   * ④ 无节次信息课程降级"未排节次"列表
   * @param {Array} allCourses 全部课程
   * @param {number} week 当前查看周（1~25）
   * @param {object} deps {searchCourses, isInWeek, todayISO, gridEditing} 课程数据层依赖（注入便于单测）；
   *   gridEditing=true 时网格总是渲染，并在空白格生成 data-slot-weekday/data-slot-period 命中区（点按新增课程）
   * @returns {{html: string, weeklyCount: number, displayCount: number, hasGrid: boolean}}
   */
  function renderTimetableGrid(allCourses, week, deps) {
    const search = deps && typeof deps.searchCourses === 'function' ? deps.searchCourses : list => list;
    const isInWeek = deps && typeof deps.isInWeek === 'function'
      ? deps.isInWeek
      : () => true;
    const esc = deps && typeof deps.escapeHtml === 'function' ? deps.escapeHtml : escapeHtml;
    const editable = Boolean(deps && deps.gridEditing);

    const weeklyCourses = search(allCourses).filter(c => isInWeek(c, week));
    const withPeriod = weeklyCourses.filter(c => c.weekday >= 1 && c.weekday <= 7 && c.period > 0);
    const noPeriod = weeklyCourses.filter(c => !(c.weekday >= 1 && c.weekday <= 7 && c.period > 0));
    // 可编辑模式至少铺 MIN_GRID_PERIODS 行，否则"只有前两节有课"时后面的空白格不存在，没法点按补课。
    const maxPeriod = withPeriod.reduce((max, c) => Math.max(max, c.endPeriod || c.period), editable ? MIN_GRID_PERIODS : 0);

    const {displayCourses, overlapGroups} = groupOverlapCourses(withPeriod);

    let grid = '';
    if (displayCourses.length || editable) {
      const chips = [];
      for (const course of displayCourses) {
        const span = Math.max(1, (course.endPeriod || course.period) - course.period + 1);
        const groupIds = course._group ? course._group.join(',') : course.id;
        const isConflict = Boolean(course._group);
        const budget = chipLineBudget(span);
        chips.push(`<div class="course-chip${isConflict ? ' is-conflict' : ''}" data-course-id="${esc(course.id)}" data-course-group="${esc(groupIds)}" style="--course-color:${courseColor(course.id)}; --chip-lines-desktop:${budget.desktop}; --chip-lines-mobile:${budget.mobile}; grid-row:${course.period + 1} / span ${span}; grid-column:${course.weekday + 1}">
          <span class="course-chip-title">${esc(course.title)}</span>
          ${budget.showTeacher ? `<span class="course-chip-teacher">${esc(course.teacher || '老师待定')}</span>` : ''}
          ${course.location ? `<span class="course-chip-meta">${esc(course.location)}</span>` : ''}
          <button class="course-chip-delete" data-course-action="delete" aria-label="删除课程「${esc(course.title)}」">×</button>
        </div>`);
      }
      const labels = [];
      const periodTimes = deps && typeof deps.periodTimes === 'function' ? deps.periodTimes : null;
      for (let period = 1; period <= maxPeriod; period++) {
        const timeLabel = periodTimes ? periodTimes(period) : '';
        const label = timeLabel ? `${period}<br><small>${esc(timeLabel)}</small>` : String(period);
        labels.push(`<div class="course-period-label" style="grid-row:${period + 1}; grid-column:1">${label}</div>`);
      }
      const todayISO = (deps && deps.todayISO) || '';
      const todayWeekday = todayISO ? new Date(`${todayISO}T12:00:00`).getDay() === 0 ? 7 : new Date(`${todayISO}T12:00:00`).getDay() : 0;
      // 星期头直接作为父网格的 grid 项（grid-row:1）——嵌套 grid 的 minmax 最小宽
      // 会被父网格压缩，两者列边界错位，课程会"压"到相邻列之间。
      const days = WEEKDAY_LABELS.map((label, index) =>
        `<div class="course-day-head${todayWeekday === index + 1 ? ' is-today' : ''}" style="grid-row:1; grid-column:${index + 2}">${esc(label)}</div>`
      ).join('');
      // 空白格命中区（仅可编辑模式）：透明格铺满无课位置，点按即"在此新增课程"。
      // 命中区先于卡片渲染，卡片后绘制自然叠在上层；重叠课程的格不算空白。
      let slots = '';
      if (editable) {
        const occupied = new Set();
        for (const c of withPeriod) {
          for (let p = c.period; p <= (c.endPeriod || c.period); p++) occupied.add(`${c.weekday}:${p}`);
        }
        const cells = [];
        for (let weekday = 1; weekday <= 7; weekday++) {
          for (let period = 1; period <= maxPeriod; period++) {
            if (occupied.has(`${weekday}:${period}`)) continue;
            cells.push(`<div class="course-slot" data-slot-weekday="${weekday}" data-slot-period="${period}" style="grid-row:${period + 1}; grid-column:${weekday + 1}" role="button" tabindex="0" aria-label="${esc(WEEKDAY_LABELS[weekday - 1])}第 ${period} 节，点按新增课程"></div>`);
          }
        }
        slots = cells.join('');
      }
      // 行高只由 styles.css 的 --period-height 决定（桌面 46px / 手机媒体查询 46px），
      // 不要写内联变量——内联优先级更高，会让媒体查询永远失效。
      grid = `<section class="course-schedule" aria-label="周课表网格" style="grid-template-rows:auto repeat(${maxPeriod}, var(--period-height))">
        ${days}
        ${slots}
        ${labels.join('')}
        ${chips.join('')}
      </section>`;
    }

    const list = noPeriod.length
      ? `<section class="course-list-fallback"><h2 class="course-day-label">未排节次</h2>${noPeriod.map(course => `
        <div class="course-chip" data-course-id="${esc(course.id)}" style="--course-color:${courseColor(course.id)}">
          <span class="course-chip-title">${esc(course.title)}</span>
          <span class="course-chip-teacher">${esc(course.teacher || '老师待定')}</span>
          ${course.location ? `<span class="course-chip-meta">${esc(course.location)}</span>` : ''}
          <button class="course-chip-delete" data-course-action="delete" aria-label="删除课程「${esc(course.title)}」">×</button>
        </div>`).join('')}</section>`
      : '';

    const gridSection = grid || list
      ? grid + list
      : `<div class="empty-state"><div class="empty-illustration">✳</div><strong>本周没有课程</strong><p>点上方「从教务系统导入课表」，登录教务系统后提取课程。</p></div>`;

    return {
      html: gridSection,
      weeklyCount: weeklyCourses.length,
      displayCount: displayCourses.length,
      hasGrid: Boolean(grid),
      overlapGroups
    };
  }

  const api = {renderTimetableGrid, groupOverlapCourses, courseColor, chipLineBudget, PERIOD_HEIGHT, MIN_GRID_PERIODS};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ShixuTimetable = api;
})(typeof window !== 'undefined' ? window : globalThis);
