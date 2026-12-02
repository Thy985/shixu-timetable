/* global window */
// 桌面组件数据快照：把课程与任务整理成组件进程可直接渲染的 7 天结构。
//
// 为什么需要这一层：安卓桌面组件（AppWidgetProvider）运行在独立进程，
// 拿不到 WebView 里的 localStorage，也无法执行页面 JS。Web 层是唯一知道
// 课表/任务状态的地方，因此由它算出快照，经 JS 桥交给原生层落盘，
// 组件只负责读文件 + 渲染。
//
// 设计为纯函数并显式注入依赖（courses / courseImport 两个数据层），
// 便于 node 单测——组件展示的"今天上什么课"必须与 App 内口径完全一致。
(function (root) {
  'use strict';

  const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  function addIsoDays(iso, count) {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() + count);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** 组件里的任务一律带 done 状态：已完成的排后面并弱化显示。 */
  function taskSort(a, b) {
    return (a.done ? 1 : 0) - (b.done ? 1 : 0)
      || (a.time || '99:99').localeCompare(b.time || '99:99');
  }

  /**
   * 生成组件快照。
   * @param {object} input
   *   courses      课程数组（courses.js 的 normalizeCourses 产物）
   *   tasks        任务数组（app.js 的 tasks，含课程任务）
   *   todayISO     今天 YYYY-MM-DD
   *   termWeek     当前学期周次（0 = 未知）
   *   termStartISO 学期第一周周一（可空）
   *   days         快照覆盖天数，默认 7
   * @param {object} deps {courses: window.ShixuCourses, courseImport: window.ShixuCourseImport}
   * @returns {object|null} 参数不合法时返回 null（调用方跳过推送，不覆盖已有快照）
   */
  function buildWidgetSnapshot(input, deps) {
    const coursesApi = deps && deps.courses;
    const importApi = deps && deps.courseImport;
    if (!coursesApi || !importApi) return null;

    const source = input || {};
    const todayISO = source.todayISO;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(todayISO || '')) return null;

    const courses = Array.isArray(source.courses) ? source.courses : [];
    const tasks = Array.isArray(source.tasks) ? source.tasks : [];
    const termWeek = Math.max(0, Number(source.termWeek) || 0);
    const termStartISO = String(source.termStartISO || '');
    const total = Math.max(1, Math.min(14, Number(source.days) || 7));
    const periodTimes = coursesApi.periodTimeMap(courses);
    const weekAnchor = {termStartISO, termWeek, todayISO};

    const days = [];
    for (let offset = 0; offset < total; offset++) {
      const date = addIsoDays(todayISO, offset);
      const weekday = new Date(`${date}T12:00:00`).getDay() || 7; // 周日 0 → 7
      const week = importApi.termWeekOf(date, weekAnchor);
      // 周次未知时不按周过滤：宁可多显示，也不让组件空着——与课表页同一取舍。
      const dayCourses = courses
        .filter(course => course && course.weekday === weekday && (week <= 0 || coursesApi.isInWeek(course, week)))
        .sort((a, b) => (Number(a.period) || 99) - (Number(b.period) || 99))
        .map(course => {
          const display = coursesApi.courseDisplay(course, periodTimes);
          // 课程任务的完成状态按"课程稳定 id + 日期"查：组件里勾掉一门课要反映真实进度。
          const taskId = `${importApi.stableCourseId(course)}@${date}`;
          const task = tasks.find(item => item && String(item.id) === taskId);
          return {
            id: course.id,
            title: course.title,
            periodLabel: display.periodLabel,
            daypartLabel: display.daypartLabel,
            timeLabel: display.timeLabel,
            locationLabel: display.locationLabel === '未标注' ? '' : display.locationLabel,
            done: task ? task.done === true : false
          };
        });
      // 课程任务不再进待办区：它们已经以"今日课程"呈现，重复列一次只会让组件显得拥挤。
      const dayTasks = tasks
        .filter(task => task && task.date === date && task.source !== 'course-import')
        .sort(taskSort)
        .map(task => ({
          id: task.id,
          title: task.title,
          time: /^\d{2}:\d{2}$/.test(task.time || '') ? task.time : '',
          done: task.done === true
        }));
      days.push({date, weekdayLabel: WEEKDAY_LABELS[weekday - 1], courses: dayCourses, tasks: dayTasks});
    }

    return {
      version: 1,
      generatedAt: Date.now(),
      todayISO,
      termWeek: importApi.termWeekOf(todayISO, weekAnchor),
      days
    };
  }

  const api = {buildWidgetSnapshot};
  root.ShixuWidgetSnapshot = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
