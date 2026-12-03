(() => {
  'use strict';
  const STORAGE_KEY = 'shixu.tasks.v1';
  // 数据结构版本：任务存储 key 保持不变，另存一个数值版本号，为后续迁移留口子。
  const SCHEMA_KEY = 'shixu.schema.v1';
  const SCHEMA_VERSION = 2;
  const RECORDS_KEY = 'shixu.records.v1';
  const COURSES_KEY = 'shixu.courses.v1';
  const COURSE_WEEK_KEY = 'shixu.course-week.v1';
  const TERM_START_KEY = 'shixu.term-start.v1'; // 学期第 1 周周一的日期（ICS 展开锚点 + 周标签日期范围）
  const TERM_WEEKS_KEY = 'shixu.term-weeks.v1'; // 学期总周数
  // 学期当前周：导入时由用户确认（优先取教务系统页面文本中的"第 N 周"），
  // 课表页默认显示该周，"本周"按钮回到该周。持久化在 COURSE_WEEK_KEY。
  const storedTermWeek = Number(readJSON(COURSE_WEEK_KEY, null));
  // 只有用户确认过周次（或已知学期起始日）才按周过滤课程任务：默认值 1 不代表真实周次，
  // 拿它过滤会让单双周课在错误的周里整门消失。
  let termWeekKnown = storedTermWeek >= 1;
  let termWeek = termWeekKnown ? Math.min(25, storedTermWeek) : 1;
  let termStartISO = readJSON(TERM_START_KEY, null) || '';
  let termTotalWeeks = Math.min(25, Math.max(1, Number(readJSON(TERM_WEEKS_KEY, null)) || 20));
  // 课表任务展开窗口：从今天起 N 天内的课进入"今天/日程"。
  // 只展开一个窗口而不是整学期，是为了不让清单被一学期的课淹没；窗口外随日期推进自然补上。
  const COURSE_TASK_WINDOW_DAYS = 14;
  // 用户手动删掉的课程任务 id：课表同步会重建任务，没有这份墓碑记录的话，
  // 删掉的课下次启动/导入就复活了。重新导入课表时清空（用户明确要求以新课表为准）。
  const COURSE_TASK_SKIP_KEY = 'shixu.course-task-skip.v1';
  const storedSkip = readJSON(COURSE_TASK_SKIP_KEY, []);
  let courseTaskSkip = new Set(Array.isArray(storedSkip) ? storedSkip.map(String) : []);
  let courseWeek = termWeek; // 当前查看周；切换后按 isInWeek 过滤
  let currentDetailCourseId = null; // 详情视图打开的课程 id
  let expandedConflictGroupId = null; // 网格下方展开的重叠课程组 id
  let courseModalEditingId = null; // 课程编辑弹层正在编辑的课程 id（null=新增）
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const pad = n => String(n).padStart(2, '0');
  const toISO = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const today = new Date();
  const todayISO = toISO(today);
  const addDays = (iso, count) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + count); return toISO(d); };
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const shortWeekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const startOfWeek = iso => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return toISO(d); };
  const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const uid = () => (globalThis.crypto?.randomUUID?.() || `t${Date.now()}${Math.random().toString(16).slice(2)}`);

  function seedTasks() {
    return [
      {id:uid(),title:'完成产品方案的最后一页',note:'把核心流程和交付时间再确认一遍',date:todayISO,time:'10:30',category:'工作',priority:'high',done:false,createdAt:Date.now()-35000},
      {id:uid(),title:'给小阳回邮件',note:'确认下周碰面的时间',date:todayISO,time:'13:00',category:'工作',priority:'medium',done:false,createdAt:Date.now()-26000},
      {id:uid(),title:'去取洗好的衣服',note:'记得带取衣凭证',date:todayISO,time:'17:30',category:'生活',priority:'medium',done:false,createdAt:Date.now()-18000},
      {id:uid(),title:'看完《设计中的设计》一章',note:'给自己留一点不被打扰的时间',date:todayISO,time:'20:30',category:'学习',priority:'low',done:false,createdAt:Date.now()-9000},
      {id:uid(),title:'整理书桌',note:'',date:todayISO,time:'',category:'生活',priority:'low',done:true,completedAt:Date.now()-3600000,createdAt:Date.now()-50000},
      {id:uid(),title:'和团队同步本周迭代',note:'整理好需要讨论的问题',date:addDays(todayISO,1),time:'11:00',category:'工作',priority:'high',done:false,createdAt:Date.now()},
      {id:uid(),title:'预约下周的牙医',note:'',date:addDays(todayISO,3),time:'',category:'生活',priority:'medium',done:false,createdAt:Date.now()}
    ];
  }
  function readJSON(key, fallback) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key));
      return parsed ?? fallback;
    } catch (_) { return fallback; }
  }
  // 旧数据迁移：缺 updatedAt 的以 createdAt 兜底（不写死空值），缺 createdAt 的用当前时间补。
  function normalizeTasks(list) {
    let changed = false;
    const next = list.map(raw => {
      if (!raw || typeof raw !== 'object') return raw;
      const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
      const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
      if (createdAt !== raw.createdAt || updatedAt !== raw.updatedAt) changed = true;
      return {...raw, createdAt, updatedAt};
    });
    return {next, changed};
  }
  function markSchema() {
    try { localStorage.setItem(SCHEMA_KEY, String(SCHEMA_VERSION)); } catch (_) {}
  }
  function loadTasks() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(parsed)) {
        const {next, changed} = normalizeTasks(parsed);
        // 迁移写回失败（如存储已满）不能因此把现有清单当成“数据不可读”重建，保持读到的数据。
        if (changed) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (_) {} }
        markSchema();
        return next;
      }
    } catch (_) { /* Restore a clean starter list if local data is unreadable. */ }
    const seeded = normalizeTasks(seedTasks()).next;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    markSchema();
    return seeded;
  }

  let tasks = loadTasks();
  // 旧数据没有记录时按“无记录”处理，不清空任何既有数据。
  let records = window.ShixuRecords.normalizeRecords(readJSON(RECORDS_KEY, []));
  // 课程表独立存储：课表页展示周期课程，今天/日程里的课程任务由 syncCourseTasks 生成。
  // 读入即按内容去重并写回——旧版本每次导入生成随机 id，设备上可能堆积同一课表的多份副本。
  const storedCourses = readJSON(COURSES_KEY, []);
  let courses = window.ShixuCourses.normalizeCourses(storedCourses);
  if (Array.isArray(storedCourses) && courses.length !== storedCourses.length) {
    try { localStorage.setItem(COURSES_KEY, JSON.stringify(courses)); } catch (_) {}
  }
  // 启动时按课表重建窗口内课程任务：旧实现只在导入那一刻生成一条"下一个该星期几"，
  // 今天/日程页因此看不到本周其余课程，手工新增/编辑的课更是完全没有任务。
  {
    const before = JSON.stringify(tasks);
    tasks = syncCourseTasks(tasks);
    if (JSON.stringify(tasks) !== before) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); } catch (_) {}
    }
  }
  let view = 'today';
  let listStatus = 'pending';
  let activeFilter = '全部';
  let searchText = '';
  let sortByPriority = true;
  let editingId = null;
  let recordSearch = '';
  let recordDayFilter = 'all';
  let expandedRecordId = null;
  let editingRecordId = null;
  let pendingDeleteRecordId = null;
  let scheduleWeekStart = startOfWeek(todayISO);
  let selectedScheduleDate = todayISO;
  let toastTimer;

  const modal = $('#modal-backdrop');
  const form = $('#task-form');
  const titleInput = $('#task-title');
  const dateInput = $('#task-date');
  const toastNode = $('#toast');

  function saveTasks(next = tasks) {
    tasks = next;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); markSchema(); pushWidgetSnapshot(); return true; }
    catch (_) { showToast('设备存储空间不足，清单暂未保存'); return false; }
  }
  function saveRecords(next = records) {
    records = next;
    try { localStorage.setItem(RECORDS_KEY, JSON.stringify(records)); markSchema(); return true; }
    catch (_) { showToast('设备存储空间不足，记录暂未保存'); return false; }
  }
  function saveCourses(next = courses) {
    courses = next;
    try { localStorage.setItem(COURSES_KEY, JSON.stringify(courses)); markSchema(); pushWidgetSnapshot(); return true; }
    catch (_) { showToast('设备存储空间不足，课程表暂未保存'); return false; }
  }
  /** 当前学期周次：有学期锚点时按给定日期精确计算（导入时存的 termWeek 会随日期过期）。 */
  function currentTermWeek(iso = todayISO) {
    if (termStartISO) {
      const week = window.ShixuCourseImport.termWeekOf(iso, {termStartISO});
      if (week >= 1) return week;
    }
    if (!termWeekKnown) return 0;
    return termWeek + Math.floor((new Date(`${iso}T12:00:00`) - new Date(`${todayISO}T12:00:00`)) / 86400000 / 7);
  }
  // ── 桌面组件快照 ──────────────────────────────────────────────
  // 组件跑在独立进程，读不到 localStorage，也不能执行页面 JS；
  // 由这里算出 7 天快照推给原生层落盘（ShixuWidgetNative → WidgetSnapshotStore）。
  // 只在数据真正落盘成功后调用，保证组件看到的永远是已保存的数据。
  function pushWidgetSnapshot() {
    const native = window.ShixuWidgetNative;
    const builder = window.ShixuWidgetSnapshot;
    if (!native || !builder) return;
    // 日期在调用时现算：App 长时间挂后台后恢复，今天可能已经不是加载页面那天。
    const freshToday = toISO(new Date());
    const snapshot = builder.buildWidgetSnapshot({
      courses,
      tasks,
      todayISO: freshToday,
      termWeek: currentTermWeek(freshToday),
      termStartISO,
      days: 7
    }, {courses: window.ShixuCourses, courseImport: window.ShixuCourseImport});
    if (!snapshot) return;
    try { native.update(JSON.stringify(snapshot)); } catch (_) { /* 组件刷新失败不影响 App 内功能 */ }
  }
  // 清单 JSON 导出（AppFunctions / 更多菜单共用）。
  function exportTasksJson() {
    const blob = new Blob([JSON.stringify(tasks, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `清单_${todayISO}.json`; a.click();
    URL.revokeObjectURL(url);
    showToast('清单已导出为 JSON');
  }
  function showToast(message) {
    toastNode.textContent = message;
    toastNode.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastNode.classList.remove('show'), 2300);
  }
  function setView(nextView) {
    view = nextView;
    activeFilter = '全部';
    // 记录页数据独立存储，切回时重新读取，避免显示旧数据。
    if (view === 'records') records = window.ShixuRecords.normalizeRecords(readJSON(RECORDS_KEY, []));
    $$('.nav-item, .mobile-nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === view));
    document.body.classList.toggle('records-mode', view === 'records');
    document.body.classList.toggle('courses-mode', view === 'courses');
    // 顶栏（品牌 + 更多菜单）只在首页显示，其余页面全屏沉浸。
    document.body.classList.toggle('view-today', view === 'today');
    $('#records-page').hidden = view !== 'records';
    $('#courses-page').hidden = view !== 'courses';
    $('#records-back').hidden = view !== 'list';
    // 右下角加号跟随当前页面：今天/日程/清单新建任务，课表新增课程，记录写一笔。
    const addLabels = {today: '新建任务', schedule: '新建日程', list: '新建任务', records: '写记录', courses: '新增课程'};
    const addLabel = addLabels[view] || '新建任务';
    $('#mobile-add').hidden = false;
    $('#mobile-add').setAttribute('aria-label', addLabel);
    $('#mobile-add').title = addLabel;
    closeMoreMenu();
    const copy = {
      today: ['今天', '把注意力留给眼前这一件事。'],
      schedule: ['日程', '连续七天安排清楚，也给每一天留点余地。'],
      list: ['清单', '待办和已完成的事，都在这里。'],
      records: ['记录', '随手记下，之后再整理。'],
      courses: ['课表', '']
    }[view];
    $('#page-title').textContent = copy[0];
    $('#page-subtitle').textContent = copy[1];
    render();
  }
  function visibleTasks() {
    let list = tasks.filter(task => {
      if (view === 'today') return task.date <= todayISO;
      if (view === 'schedule') return task.date === selectedScheduleDate;
      return listStatus === 'done' ? task.done : !task.done;
    });
    if (activeFilter !== '全部') list = list.filter(task => task.category === activeFilter);
    if (searchText) {
      const q = searchText.toLocaleLowerCase();
      list = list.filter(task => `${task.title} ${task.note || ''} ${task.category}`.toLocaleLowerCase().includes(q));
    }
    if (view === 'schedule') {
      list.sort((a,b) => (a.time || '99:99').localeCompare(b.time || '99:99') || (a.createdAt || 0) - (b.createdAt || 0));
    } else if (sortByPriority) {
      const rank = {high:0,medium:1,low:2};
      list.sort((a,b) => a.date.localeCompare(b.date) || (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1) || (a.time || '99:99').localeCompare(b.time || '99:99'));
    } else {
      list.sort((a,b) => a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99') || (b.createdAt || 0)-(a.createdAt || 0));
    }
    return list;
  }
  function categoryClass(category) { return category === '工作' ? 'category-work' : category === '生活' ? 'category-life' : 'category-learn'; }
  function priorityLabel(priority) { return ({high:'重要',medium:'普通',low:'稍后'})[priority] || '普通'; }
  function dateLabel(iso) {
    if (iso === todayISO) return '今天';
    if (iso === addDays(todayISO, 1)) return '明天';
    const d = new Date(`${iso}T12:00:00`);
    return `${d.getMonth()+1}月${d.getDate()}日 · ${weekdays[d.getDay()]}`;
  }
  function weekRangeLabel(start) {
    const end = addDays(start, 6);
    const first = new Date(`${start}T12:00:00`);
    const last = new Date(`${end}T12:00:00`);
    if (first.getFullYear() !== last.getFullYear()) return `${first.getFullYear()}年${first.getMonth()+1}月${first.getDate()}日 — ${last.getFullYear()}年${last.getMonth()+1}月${last.getDate()}日`;
    const year = first.getFullYear() !== today.getFullYear() ? `${first.getFullYear()}年` : '';
    if (first.getMonth() === last.getMonth()) return `${year}${first.getMonth()+1}月${first.getDate()}日 — ${last.getDate()}日`;
    return `${year}${first.getMonth()+1}月${first.getDate()}日 — ${last.getMonth()+1}月${last.getDate()}日`;
  }
  function taskMarkup(task, index) {
    const timeMarkup = task.time ? `<span class="meta-pill"><time>${safe(task.time)}</time></span>` : '';
    const dueMarkup = task.date !== todayISO ? `<span class="meta-pill">${safe(dateLabel(task.date))}</span>` : '';
    // 今天页里逾期的未完成任务：醒目标记「逾期 N 天」，并给一键顺延入口。
    const overdueDays = Math.round((new Date(`${todayISO}T12:00:00`) - new Date(`${task.date}T12:00:00`)) / 86400000);
    const isOverdue = view === 'today' && task.date < todayISO && !task.done;
    const overdueMarkup = isOverdue ? `<span class="meta-pill overdue-pill">逾期 ${overdueDays} 天</span>` : '';
    const postponeMarkup = isOverdue ? `<button class="task-postpone" data-action="postpone" aria-label="把「${safe(task.title)}」顺延到今天" title="顺延到今天">顺延</button>` : '';
    const noteMarkup = task.note ? `<p class="task-note">${safe(task.note)}</p>` : '';
    return `<article class="task-card${task.done ? ' is-done' : ''}" data-id="${safe(task.id)}" style="animation-delay:${Math.min(index * 30, 180)}ms">
      <button class="task-check" data-action="toggle" aria-label="${task.done ? '标记为未完成' : '完成任务'}" aria-pressed="${task.done}"><svg viewBox="0 0 16 16"><path d="m3 8 3.2 3.2L13 4.5"/></svg></button>
      <div class="task-body" data-action="edit"><p class="task-title">${safe(task.title)}</p>${noteMarkup}<div class="task-meta">${timeMarkup}${dueMarkup}${overdueMarkup}<span class="meta-pill ${categoryClass(task.category)}">${safe(task.category)}</span><span class="priority-pill ${safe(task.priority)}">${task.priority === 'high' ? '↑' : task.priority === 'low' ? '↓' : '·'} ${priorityLabel(task.priority)}</span></div></div>
      <div class="task-actions">${postponeMarkup}<button class="task-icon-button" data-action="delete" aria-label="删除任务" title="删除">×</button></div>
    </article>`;
  }
  function emptyMarkup() {
    const title = searchText ? '没有找到相关任务' : activeFilter !== '全部' ? `还没有「${safe(activeFilter)}」分类的任务` : view === 'schedule' ? '这一天还没有安排' : view === 'list' && listStatus === 'done' ? '还没有完成的任务' : '清单很轻，刚刚好';
    const sub = searchText ? '换个关键词试试吧。' : view === 'schedule' ? '选一天并添加一条安排，之后也可以继续编辑。' : view === 'list' && listStatus === 'done' ? '完成的任务会收在这里，随时可以查看。' : '点一下「新建任务」，把想做的事放进来。';
    return `<div class="empty-state"><div class="empty-illustration">✳</div><strong>${title}</strong><p>${sub}</p></div>`;
  }
  function groupedMarkup(list) {
    if (!list.length) return emptyMarkup();
    let groups = [];
    if (view === 'schedule') {
      const pending = list.filter(t => !t.done);
      const done = list.filter(t => t.done);
      if (pending.length) groups.push(['待完成', pending]);
      if (done.length) groups.push(['已完成', done]);
    } else if (view === 'today') {
      const high = list.filter(t => !t.done && t.priority === 'high');
      const other = list.filter(t => !t.done && t.priority !== 'high');
      const done = list.filter(t => t.done);
      if (high.length) groups.push(['优先完成', high]);
      if (other.length) groups.push(['稍后安排', other]);
      if (done.length) groups.push(['已完成', done]);
    } else {
      const dates = [...new Set(list.map(t => t.date))].sort();
      groups = dates.map(date => [dateLabel(date), list.filter(t => t.date === date)]);
    }
    let idx = 0;
    return groups.map(([label, items]) => `<section class="task-group"><h2 class="group-heading">${safe(label)}</h2>${items.map(task => taskMarkup(task, idx++)).join('')}</section>`).join('');
  }
  function renderWeekPlanner() {
    const weekEnd = addDays(scheduleWeekStart, 6);
    $('#week-range').textContent = weekRangeLabel(scheduleWeekStart);
    const buttons = [];
    for (let offset = 0; offset < 7; offset++) {
      const date = addDays(scheduleWeekStart, offset);
      const day = new Date(`${date}T12:00:00`);
      const dayTasks = tasks.filter(task => task.date === date);
      const selected = date === selectedScheduleDate;
      buttons.push(`<button type="button" class="week-day${selected ? ' selected' : ''}${date === todayISO ? ' is-today' : ''}${dayTasks.length ? ' has-events' : ''}" data-schedule-date="${date}" aria-pressed="${selected}" aria-label="${date}，${dayTasks.length}项安排"><span class="week-day-name">${shortWeekdays[day.getDay()]}</span><strong>${day.getDate()}</strong><span class="week-day-count">${dayTasks.length ? `${dayTasks.length}项` : '空'}</span><i aria-hidden="true"></i></button>`);
    }
    $('#week-days').innerHTML = buttons.join('');
    const selectedTasks = tasks.filter(task => task.date === selectedScheduleDate);
    const selectedDate = new Date(`${selectedScheduleDate}T12:00:00`);
    const label = selectedScheduleDate === todayISO ? '今天的安排' : `${selectedDate.getMonth()+1}月${selectedDate.getDate()}日 · ${weekdays[selectedDate.getDay()]}`;
    $('#planner-selected-label').textContent = label;
    $('#planner-selected-count').textContent = `${selectedTasks.length} 项 · 完成 ${selectedTasks.filter(task => task.done).length}`;
  }
  function render() {
    let focusTasks;
    let progressTitle;
    if (view === 'schedule') {
      focusTasks = tasks.filter(task => task.date === selectedScheduleDate);
      const focus = new Date(`${selectedScheduleDate}T12:00:00`);
      $('#date-label').textContent = `${focus.getMonth()+1}月${focus.getDate()}日 · ${weekdays[focus.getDay()]}`;
      progressTitle = '所选日进度';
    } else if (view === 'list') {
      focusTasks = tasks;
      $('#date-label').textContent = '任务总览';
      progressTitle = '清单完成进度';
    } else {
      // 今日进度：分母只算今天到期的任务；逾期单独计数，不混进百分比。
      focusTasks = tasks.filter(task => task.date === todayISO);
      $('#date-label').textContent = `今天 · ${weekdays[today.getDay()]}`;
      progressTitle = '今日进度';
    }
    const focusDone = focusTasks.filter(task => task.done).length;
    const pct = focusTasks.length ? Math.round(focusDone / focusTasks.length * 100) : 0;
    $('#progress-title').textContent = progressTitle;
    $('#progress-fraction').textContent = `${focusDone} / ${focusTasks.length}`;
    $('#progress-caption').textContent = focusTasks.length ? (pct === 100 ? '这部分安排都完成啦，太棒了' : '一步一步来，已经很不错了') : (view === 'schedule' ? '选一天，慢慢把安排添进来' : '添加一件小事，开始今天');
    $('#progress-percent').textContent = `${pct}%`;
    $('#progress-bar').style.width = `${pct}%`;
    const overdueNode = $('#progress-overdue');
    if (overdueNode) {
      const overdueCount = tasks.filter(task => task.date < todayISO && !task.done).length;
      const showOverdue = view === 'today' && overdueCount > 0;
      overdueNode.hidden = !showOverdue;
      overdueNode.textContent = showOverdue ? `另有过期 ${overdueCount} 项` : '';
    }

    const todayNavCount = tasks.filter(t => t.date <= todayISO && !t.done).length;
    const pendingCount = tasks.filter(t => !t.done).length;
    const doneCount = tasks.filter(t => t.done).length;
    const weekEnd = addDays(scheduleWeekStart, 6);
    const plannerCount = tasks.filter(t => t.date >= scheduleWeekStart && t.date <= weekEnd).length;
    $('#today-count').textContent = todayNavCount;
    $('#schedule-count').textContent = plannerCount;
    $('#pending-count').textContent = pendingCount;
    $('#done-count').textContent = doneCount;
    $('#all-chip-count').textContent = visibleTasks().length;
    $('#week-planner').hidden = view !== 'schedule';
    $('#list-status-switch').hidden = view !== 'list';
    $('#add-button-label').textContent = view === 'schedule' ? '新建日程' : '新建任务';
    $('#sort-button').hidden = view === 'schedule';
    renderWeekPlanner();
    $$('.chip[data-filter]').forEach(chip => chip.classList.toggle('active', chip.dataset.filter === activeFilter));
    $$('.status-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.listStatus === listStatus));
    $('#task-list').innerHTML = groupedMarkup(visibleTasks());
    $('#sort-button').querySelector('span').textContent = sortByPriority ? '优先级' : '日期';
    renderRecords();
    renderCourses();
  }
  // —— 记录页 ——
  const recordDayOf = ms => toISO(new Date(ms));
  function recordDayLabel(iso) {
    if (iso === todayISO) return '今天';
    if (iso === addDays(todayISO, -1)) return '昨天';
    const d = new Date(`${iso}T12:00:00`);
    return `${d.getMonth()+1}月${d.getDate()}日 · ${weekdays[d.getDay()]}`;
  }
  function recordClock(ms) {
    const d = new Date(ms);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function recordMarkup(entry) {
    const expanded = expandedRecordId === entry.id;
    const editing = editingRecordId === entry.id;
    const pendingDelete = pendingDeleteRecordId === entry.id;
    const body = editing
      ? `<textarea class="record-edit" id="record-edit-input" rows="3" maxlength="2000" aria-label="编辑记录">${safe(entry.content)}</textarea>
        <div class="record-actions"><button type="button" class="record-action primary" data-record-action="save-edit">保存</button><button type="button" class="record-action" data-record-action="cancel-edit">取消</button></div>`
      : `<div class="record-main" data-record-action="toggle-expand" role="button" tabindex="0" aria-expanded="${expanded}">
          <span class="record-meta"><span class="record-time">${safe(recordDayLabel(recordDayOf(entry.createdAt)))} ${safe(recordClock(entry.createdAt))}</span></span>
          <span class="record-content${expanded ? ' expanded' : ''}">${safe(entry.content).replace(/\n/g, '<br>')}</span>
        </div>
        <div class="record-actions"><button type="button" class="record-action" data-record-action="edit">编辑</button><button type="button" class="record-action${pendingDelete ? ' danger' : ''}" data-record-action="delete">${pendingDelete ? '确认删除？' : '删除'}</button></div>`;
    return `<article class="record-card${expanded ? ' is-expanded' : ''}" data-record-id="${safe(entry.id)}">${body}</article>`;
  }
  function renderRecords() {
    if (!$('#record-list')) return;
    const dayMatched = records.filter(entry => {
      if (recordDayFilter === 'all') return true;
      const key = recordDayOf(entry.createdAt);
      return recordDayFilter === 'today' ? key === todayISO : key === addDays(todayISO, -1);
    });
    const filtered = window.ShixuRecords.sortNewestFirst(window.ShixuRecords.searchRecords(dayMatched, recordSearch));
    const days = [...new Set(filtered.map(entry => recordDayOf(entry.createdAt)))];
    const markup = days.map(day => `<section class="record-group"><h2 class="group-heading">${safe(recordDayLabel(day))}</h2>${filtered.filter(entry => recordDayOf(entry.createdAt) === day).map(recordMarkup).join('')}</section>`).join('');
    $('#record-list').innerHTML = markup || `<div class="empty-state"><div class="empty-illustration">✳</div><strong>${recordSearch ? '没有匹配的记录' : '还没有记录'}</strong><p>${recordSearch ? '换个关键词试试。' : '在上面写一句，保存后就出现在这里。'}</p></div>`;
    $('#records-task-count').textContent = tasks.length;
    $('#records-count').textContent = records.length;
    $('#records-date-label').textContent = `今天 · ${weekdays[today.getDay()]}`;
    $$('#record-day-switch .chip').forEach(chip => chip.classList.toggle('active', chip.dataset.recordDay === recordDayFilter));
  }
  // —— 课表页（参考 zhengfang-apk ScheduleScreen 语义还原）——
  let courseSearch = '';
  const COURSE_COLORS = ['#3c5c46', '#5c6bc0', '#c07a3c', '#8a5fa8', '#3c8a9e', '#a8543c', '#6b8a3c', '#7a4a6b'];
  function courseColor(id) {
    let hash = 0;
    for (let i = 0; i < String(id).length; i++) hash = ((hash << 5) - hash + String(id).charCodeAt(i)) | 0;
    return COURSE_COLORS[Math.abs(hash) % COURSE_COLORS.length];
  }
  function courseCellMarkup(course) {
    const teacher = course.teacher || '老师待定';
    const room = course.location || '';
    return `<div class="course-chip" data-course-id="${safe(course.id)}" style="--course-color:${courseColor(course.id)}">
      <span class="course-chip-title">${safe(course.title)}</span>
      <span class="course-chip-teacher">${safe(teacher)}</span>
      ${room ? `<span class="course-chip-meta">${safe(room)}</span>` : ''}
      <button class="course-chip-delete" data-course-action="delete" aria-label="删除课程「${safe(course.title)}」">×</button>
    </div>`;
  }
  /**
   * 周网格课表渲染（zhengfang-apk TimetableLayout 语义 1:1 移植，渲染逻辑在
   * timetable-render.js 单点维护——app.js 与桌面预览页共用同一函数）。
   */
  function renderCourses() {
    if (!$('#course-grid')) return;
    // 从本周课程推导节次→时间映射（同一节次取最早 startTime~最晚 endTime）
    const periodTimeMap = {};
    for (const c of courses) {
      if (c.period > 0 && c.startTime) {
        if (!periodTimeMap[c.period] || c.startTime < periodTimeMap[c.period].start) {
          periodTimeMap[c.period] = {start: c.startTime, end: c.endTime || ''};
        }
      }
    }
    const result = window.ShixuTimetable.renderTimetableGrid(courses, courseWeek, {
      searchCourses: keyword => window.ShixuCourses.searchCourses(courses, courseSearch),
      isInWeek: (course, week) => window.ShixuCourses.isInWeek(course, week),
      escapeHtml: safe,
      todayISO,
      // 搜索时网格保持可编辑会让"没匹配到的课"看起来像被删了——命中搜索时不铺空白格。
      gridEditing: !courseSearch,
      periodTimes: period => {
        const t = periodTimeMap[period];
        if (!t) return '';
        return t.end ? `${t.start}-${t.end}` : t.start;
      }
    });
    $('#course-grid').innerHTML = result.html;
    // 重叠组展开列表：点按"N 门重叠"后在网格下方展开（避免 alert 阻断 WebView）。
    const conflictHtml = (() => {
      if (!expandedConflictGroupId) return '';
      const groupCourses = result.overlapGroups
        .filter(g => g.courses[0].id === expandedConflictGroupId)
        .flatMap(g => g.courses);
      if (!groupCourses.length) return '';
      const rows = groupCourses.map(c =>
        `<div class="conflict-list-item"><strong>${safe(c.title)}</strong><span>${c.period}-${c.endPeriod || c.period}节${c.teacher ? ' · ' + safe(c.teacher) : ''}${c.location ? ' · ' + safe(c.location) : ''}</span></div>`
      ).join('');
      return `<section class="conflict-list"><div class="conflict-list-head">${groupCourses.length} 门重叠课程（再点按收起）</div>${rows}</section>`;
    })();
    $('#course-grid').innerHTML = result.html + conflictHtml;
    $('#course-summary').textContent = `本周 ${result.weeklyCount} 门 · 共 ${courses.length} 门课程`;
    $('#courses-count').textContent = courses.length;
    // 周标签：有学期锚点时显示日期范围（第 N 周 09-07~09-13），否则只显示周数
    const weekLabel = termStartISO
      ? (() => {
          const start = addDays(termStartISO, (courseWeek - 1) * 7);
          const end = addDays(start, 6);
          const fmt = iso => iso.slice(5).replace('-', '/');
          return `第 ${courseWeek} 周 · ${fmt(start)}~${fmt(end)}`;
        })()
      : `第 ${courseWeek} 周`;
    $('#course-week-label').textContent = weekLabel;
    $('#courses-import-btn').hidden = view !== 'courses';
  }
  function openModal(task = null) {
    editingId = task?.id || null;
    if (!editingId && view === 'list' && listStatus === 'done') {
      listStatus = 'pending';
      render();
    }
    const scheduleMode = view === 'schedule';
    form.reset();
    $('#modal-title').textContent = editingId ? (scheduleMode ? '编辑日程' : '编辑任务') : (scheduleMode ? '新建日程' : '新建任务');
    $('#modal-kicker').textContent = scheduleMode ? '给这一天安排一件事' : '给重要的事，留个位置';
    $('#task-title-label').textContent = scheduleMode ? '日程名称' : '任务名称';
    $('#save-label').textContent = editingId ? '保存修改' : (scheduleMode ? '创建日程' : '创建任务');
    $('#task-title').value = task?.title || '';
    $('#task-note').value = task?.note || '';
    dateInput.value = task?.date || (scheduleMode ? selectedScheduleDate : todayISO);
    $('#task-time').value = task?.time || '';
    $('#task-category').value = task?.category || (activeFilter !== '全部' ? activeFilter : '工作');
    $('#task-priority').value = task?.priority || 'medium';
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    setTimeout(() => titleInput.focus({preventScroll:true}), 40);
  }
  function closeModal() { modal.hidden = true; document.body.style.overflow = ''; editingId = null; }
  function saveForm(event) {
    event.preventDefault();
    const data = new FormData(form);
    const title = String(data.get('title') || '').trim();
    if (!title) { titleInput.focus(); return; }
    const existing = editingId ? tasks.find(t => t.id === editingId) : null;
    const task = {
      id: existing?.id || uid(), title, note: String(data.get('note') || '').trim(),
      date: String(data.get('date') || todayISO), time: String(data.get('time') || ''),
      category: String(data.get('category') || '工作'), priority: String(data.get('priority') || 'medium'),
      done: existing?.done || false, createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now(),
      ...(existing?.completedAt ? {completedAt:existing.completedAt} : {})
    };
    if (existing) tasks = tasks.map(t => t.id === existing.id ? task : t);
    else tasks = [task, ...tasks];
    saveTasks();
    const scheduleMode = view === 'schedule';
    closeModal(); render(); showToast(existing ? '修改已保存' : (scheduleMode ? '已加入日程' : '已加入清单'));
  }
  function toggleTask(id) {
    tasks = tasks.map(t => t.id === id ? {...t, done:!t.done, completedAt:!t.done ? Date.now() : null, updatedAt:Date.now()} : t);
    const saved = saveTasks(); render();
    if (!saved) return false;
    const task = tasks.find(t => t.id === id);
    showToast(task?.done ? '完成一件，真不错' : '已移回待办');
    return true;
  }
  function postponeTask(id) {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    tasks = tasks.map(t => t.id === id ? {...t, date: todayISO, updatedAt: Date.now()} : t);
    if (!saveTasks()) return;
    render(); showToast('已顺延到今天');
  }
  function deleteTask(id) {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    tasks = tasks.filter(t => t.id !== id);
    // 课程任务被删后记墓碑，否则下次课表同步会按课程把它重建出来。
    if (task.source === 'course-import') rememberSkippedCourseTask(id);
    saveTasks(); render(); showToast('任务已删除');
  }
  function rememberSkippedCourseTask(id) {
    courseTaskSkip.add(String(id));
    try { localStorage.setItem(COURSE_TASK_SKIP_KEY, JSON.stringify([...courseTaskSkip])); } catch (_) {}
  }

  $$('.nav-item, .mobile-nav-item').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  // 更多菜单（顶栏"···"）：导入/导出/课表 ICS/搜索，替代分散的顶栏按钮。
  function closeMoreMenu() {
    const menu = $('#more-menu');
    const btn = $('#more-btn');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  $('#more-btn').addEventListener('click', event => {
    event.stopPropagation();
    const menu = $('#more-menu');
    const open = menu.hidden;
    menu.hidden = !open;
    $('#more-btn').setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('#more-menu') && !event.target.closest('#more-btn')) closeMoreMenu();
  });
  $('#more-menu').addEventListener('click', event => {
    const item = event.target.closest('[data-more-action]');
    if (!item) return;
    closeMoreMenu();
    const action = item.dataset.moreAction;
    if (action === 'import') $('#import-file').click();
    else if (action === 'export') exportTasksJson();
    else if (action === 'course-export') $('#course-export-btn').click();
    else if (action === 'search') {
      const wrap = $('#search-wrap');
      wrap.hidden = false;
      $('#search-input').focus();
    }
  });
  $$('.chip[data-filter]').forEach(chip => chip.addEventListener('click', () => { activeFilter = chip.dataset.filter; render(); }));
  $$('.status-tab').forEach(tab => tab.addEventListener('click', () => { listStatus = tab.dataset.listStatus; render(); }));
  $('#week-days').addEventListener('click', event => {
    const button = event.target.closest('[data-schedule-date]');
    if (!button) return;
    selectedScheduleDate = button.dataset.scheduleDate;
    render();
  });
  $('#week-prev').addEventListener('click', () => { scheduleWeekStart = addDays(scheduleWeekStart, -7); selectedScheduleDate = addDays(selectedScheduleDate, -7); render(); });
  $('#week-next').addEventListener('click', () => { scheduleWeekStart = addDays(scheduleWeekStart, 7); selectedScheduleDate = addDays(selectedScheduleDate, 7); render(); });
  $('#week-today').addEventListener('click', () => { scheduleWeekStart = startOfWeek(todayISO); selectedScheduleDate = todayISO; render(); });
  $('#add-task').addEventListener('click', () => openModal());
  // 加号按当前页面分流：课表→课程弹层（预填今天星期），记录→聚焦记录输入框，其余→任务/日程弹层。
  $('#mobile-add').addEventListener('click', () => {
    if (view === 'courses') {
      const todayWeekday = new Date(`${todayISO}T12:00:00`).getDay() || 7; // 周日 0 → 7
      openCourseModal(null, {weekday: todayWeekday, period: 1});
      return;
    }
    if (view === 'records') {
      const input = $('#record-input');
      if (!input) return;
      input.scrollIntoView({block: 'center', behavior: 'smooth'});
      input.focus({preventScroll: true});
      return;
    }
    openModal();
  });
  $('#modal-close').addEventListener('click', closeModal);
  $('#cancel-modal').addEventListener('click', closeModal);
  modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });
  form.addEventListener('submit', saveForm);
  $('#task-list').addEventListener('click', event => {
    const card = event.target.closest('.task-card');
    if (!card) return;
    const id = card.dataset.id;
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'toggle') toggleTask(id);
    else if (action === 'delete') deleteTask(id);
    else if (action === 'postpone') postponeTask(id);
    else if (action === 'edit') openModal(tasks.find(t => t.id === id));
  });
  $('#sort-button').addEventListener('click', () => { sortByPriority = !sortByPriority; render(); });
  $('#search-toggle').addEventListener('click', () => {
    const wrap = $('#search-wrap');
    wrap.hidden = !wrap.hidden;
    if (!wrap.hidden) $('#search-input').focus();
  });
  $('#search-close').addEventListener('click', () => {
    $('#search-wrap').hidden = true; $('#search-input').value = ''; searchText = ''; render();
  });
  $('#search-input').addEventListener('input', event => { searchText = event.target.value.trim(); render(); });
  // 「新者胜」合并：同 id 比较 updatedAt（缺失退回 createdAt），新的覆盖旧的；内容一致计入跳过；
  // 只合并不删除本地多余任务，也不替换现有清单。
  function taskContentKey(task) {
    return JSON.stringify([task.title, task.note || '', task.date, task.time || '', task.category, task.priority, !!task.done]);
  }
  function stampOf(task) {
    return Number.isFinite(task.updatedAt) ? task.updatedAt : (Number.isFinite(task.createdAt) ? task.createdAt : 0);
  }
  function mergeImportedTasks(local, incoming) {
    const byId = new Map(local.map(task => [String(task.id), task]));
    const added = [];
    const updatedIds = new Set();
    let skipped = 0;
    for (const task of incoming) {
      const id = String(task.id);
      const current = byId.get(id);
      if (!current) { byId.set(id, task); added.push(task); continue; }
      if (taskContentKey(current) === taskContentKey(task)) { skipped += 1; continue; }
      if (stampOf(task) > stampOf(current)) { byId.set(id, task); updatedIds.add(id); }
      else skipped += 1;
    }
    const kept = local.map(task => updatedIds.has(String(task.id)) ? byId.get(String(task.id)) : task);
    return {tasks: [...added, ...kept], added: added.length, updated: updatedIds.size, skipped};
  }
  $('#records-back').addEventListener('click', () => setView('records'));
  $('#records-all-tasks').addEventListener('click', () => setView('list'));
  $('#record-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = $('#record-input');
    const raw = input.value;
    const entry = window.ShixuRecords.createRecord(raw);
    if (!entry) { showToast('写点什么再保存'); return; }
    const truncated = raw.replace(/\r\n/g, '\n').trim().length > window.ShixuRecords.MAX_LENGTH;
    if (!saveRecords([entry, ...records])) return;
    input.value = '';
    recordSearch = ''; recordDayFilter = 'all'; expandedRecordId = null; editingRecordId = null; pendingDeleteRecordId = null;
    $('#record-search').value = '';
    renderRecords(); showToast(truncated ? `记录最多 ${window.ShixuRecords.MAX_LENGTH} 字，已截断保存` : '已记下');
  });
  $('#record-search').addEventListener('input', event => { recordSearch = event.target.value; renderRecords(); });
  $('#course-search').addEventListener('input', event => { courseSearch = event.target.value; renderCourses(); });
  $('#course-week-prev').addEventListener('click', () => { courseWeek = Math.max(1, courseWeek - 1); renderCourses(); });
  $('#course-week-next').addEventListener('click', () => { courseWeek = Math.min(25, courseWeek + 1); renderCourses(); });
  $('#course-week-today').addEventListener('click', () => { courseWeek = termWeek; renderCourses(); });
  $('#courses-import-btn').addEventListener('click', () => {
    if (window.ShixuCourseNative && typeof window.ShixuCourseNative.openCourseImport === 'function') window.ShixuCourseNative.openCourseImport();
    else $('#import-file').click();
  });
  $('#course-export-btn').addEventListener('click', () => {
    // ICS 日历导出（开源社区通用适配器：导入系统日历，无需同步后端）
    const ics = window.ShixuCourseImport.coursesToIcs(courses, {termStartISO, totalWeeks: termTotalWeeks});
    const blob = new Blob([ics], {type: 'text/calendar'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `课表_${todayISO}.ics`; a.click();
    URL.revokeObjectURL(url);
    showToast('课表已导出为日历文件');
  });
  $('#course-detail').addEventListener('click', event => {
    const action = event.target.closest('[data-course-detail-action]')?.dataset.courseDetailAction;
    if (action === 'close') { closeCourseDetail(); return; }
    if (action === 'edit') {
      const course = courses.find(c => c.id === currentDetailCourseId);
      if (!course) { closeCourseDetail(); return; }
      closeCourseDetail();
      openCourseModal(course);
      return;
    }
    if (action === 'delete') {
      const id = $('#course-detail').querySelector('.course-detail-delete')?.dataset.courseId;
      // 删除按钮当前绑定的是打开时的课程——直接用打开的详情数据
      const course = courses.find(c => c.title && c.id === currentDetailCourseId);
      if (!course) { closeCourseDetail(); return; }
      if (!window.confirm(`删除课程「${course.title}」？对应的课程任务会一并从今天/日程移除。`)) return;
      saveCourses(window.ShixuCourses.deleteCourse(courses, course.id));
      saveTasks(syncCourseTasks(tasks));
      closeCourseDetail();
      render();
      showToast('课程已从课表删除');
    }
  });
  $('#course-detail-backdrop').addEventListener('click', closeCourseDetail);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('#course-detail').hidden) closeCourseDetail(); });
  // 空白格命中区：点按即在该格新增课程（预填星期与节次）。
  function openCourseModalFromSlot(slot) {
    if (!slot) return;
    openCourseModal(null, {
      weekday: Number(slot.dataset.slotWeekday),
      period: Number(slot.dataset.slotPeriod)
    });
  }
  $('#course-grid').addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const slot = event.target.closest('[data-slot-weekday]');
    if (!slot) return;
    event.preventDefault();
    openCourseModalFromSlot(slot);
  });
  $('#course-grid').addEventListener('click', event => {
    const slot = event.target.closest('[data-slot-weekday]');
    if (slot) { openCourseModalFromSlot(slot); return; }
    const target = event.target.closest('[data-course-action]');
    if (target) {
      const card = event.target.closest('[data-course-id]');
      if (!card) return;
      if (target.dataset.courseAction === 'delete') {
        const id = card.dataset.courseId;
        const course = courses.find(c => c.id === id);
        if (!course) return;
        if (!window.confirm(`删除课程「${course.title}」？对应的课程任务会一并从今天/日程移除。`)) return;
        saveCourses(window.ShixuCourses.deleteCourse(courses, id));
        saveTasks(syncCourseTasks(tasks));
        closeCourseDetail();
        render();
        showToast('课程已从课表删除');
      }
      return;
    }
    // 重叠课程组：点按在网格下方展开组内课程列表（避免 window.alert 阻断 WebView）。
    // 单人课程也带 data-course-group（等于自身 id），必须落到下方详情分支，不能提前 return。
    const chip = event.target.closest('[data-course-group]');
    if (chip) {
      const groupIds = String(chip.dataset.courseGroup || '').split(',').filter(Boolean);
      if (groupIds.length >= 2) {
        if (expandedConflictGroupId === groupIds[0]) { expandedConflictGroupId = null; }
        else { expandedConflictGroupId = groupIds[0]; }
        renderCourses();
        return;
      }
    }
    // 普通课程芯片：点按打开详情。
    const courseChip = event.target.closest('.course-chip[data-course-id]');
    if (!courseChip) return;
    const course = courses.find(c => c.id === courseChip.dataset.courseId);
    if (course) openCourseDetail(course);
  });

  // 课程详情视图：全字段展示 + 删除入口。
  function openCourseDetail(course) {
    const detail = $('#course-detail');
    if (!detail) return;
    currentDetailCourseId = course.id;
    const rows = [
      ['课程', course.title],
      ['教师', course.teacher || '待定'],
      ['地点', course.location || '待定'],
      ['星期', course.weekday >= 1 && course.weekday <= 7 ? weekdays[course.weekday % 7] : '未标注'],
      ['时间', course.startTime ? `${course.startTime}${course.endTime ? '-' + course.endTime : ''}` : '未标注'],
      ['节次', course.period > 0 ? `${course.period}-${course.endPeriod || course.period} 节` : '未标注'],
      ['周次', course.weeks || '全周']
    ];
    detail.innerHTML = `
      <div class="course-detail-head">
        <strong>课程详情</strong>
        <button type="button" class="course-detail-close" data-course-detail-action="close" aria-label="关闭">×</button>
      </div>
      <dl class="course-detail-rows">${rows.map(([k, v]) =>
        `<div><dt>${safe(k)}</dt><dd>${safe(v)}</dd></div>`).join('')}</dl>
      <div class="course-detail-actions">
        <button type="button" class="course-detail-edit" data-course-detail-action="edit">编辑课程</button>
        <button type="button" class="course-detail-delete" data-course-detail-action="delete">删除课程</button>
      </div>`;
    detail.hidden = false;
    $('#course-detail-backdrop').hidden = false;
  }

  // —— 课程编辑弹层（空白格点按新增 / 详情页编辑共用）——
  const courseModal = $('#course-modal-backdrop');
  const courseForm = $('#course-form');
  const PERIOD_CHOICES = 20; // 与 courses.js normalizeFields 的节次上限一致

  function fillPeriodOptions() {
    const options = Array.from({length: PERIOD_CHOICES}, (_, i) => i + 1)
      .map(p => `<option value="${p}">第 ${p} 节</option>`).join('');
    $('#course-period').innerHTML = options;
    $('#course-end-period').innerHTML = options;
  }

  /**
   * 打开课程编辑弹层。
   * @param {object|null} course 要编辑的课程；null = 新增
   * @param {{weekday?:number, period?:number}} seed 新增时的预填位置（来自点按的空白格）
   */
  function openCourseModal(course = null, seed = {}) {
    courseModalEditingId = course?.id || null;
    courseForm.reset();
    const weekday = course ? course.weekday : (seed.weekday || 1);
    const period = course ? (course.period || 1) : (seed.period || 1);
    const endPeriod = course ? (course.endPeriod || course.period || period) : period;
    $('#course-modal-title').textContent = course ? '编辑课程' : '新增课程';
    $('#course-modal-kicker').textContent = course
      ? '修改后保存，网格与提醒同步更新'
      : `${weekday >= 1 && weekday <= 7 ? weekdays[weekday % 7] : ''}第 ${period} 节`;
    $('#course-save-label').textContent = course ? '保存修改' : '新增课程';
    $('#course-title').value = course?.title || '';
    $('#course-teacher').value = course?.teacher || '';
    $('#course-location').value = course?.location || '';
    $('#course-weekday').value = String(weekday);
    $('#course-weeks').value = course?.weeks || '';
    $('#course-period').value = String(period);
    $('#course-end-period').value = String(Math.max(period, endPeriod));
    $('#course-start-time').value = course?.startTime || '';
    $('#course-end-time').value = course?.endTime || '';
    courseModal.hidden = false;
    document.body.style.overflow = 'hidden';
    setTimeout(() => $('#course-title').focus({preventScroll: true}), 40);
  }
  function closeCourseModal() {
    courseModal.hidden = true;
    document.body.style.overflow = '';
    courseModalEditingId = null;
  }

  /** 课程编辑保存：新增用 createCourse 规范字段，编辑保留原 id 与 importedAt，updatedAt 刷新。 */
  function saveCourseForm(event) {
    event.preventDefault();
    const data = new FormData(courseForm);
    const title = String(data.get('title') || '').trim();
    if (!title) { $('#course-title').focus(); return; }
    const weekday = Number(data.get('weekday'));
    const period = Number(data.get('period'));
    const endPeriod = Math.max(period, Number(data.get('endPeriod')) || period);
    const existing = courseModalEditingId ? courses.find(c => c.id === courseModalEditingId) : null;
    const fields = {
      title,
      teacher: String(data.get('teacher') || '').trim(),
      location: String(data.get('location') || '').trim(),
      weekday,
      period,
      endPeriod,
      weeks: String(data.get('weeks') || '').trim(),
      startTime: String(data.get('startTime') || ''),
      endTime: String(data.get('endTime') || '')
    };
    let next;
    if (existing) {
      const updated = window.ShixuCourses.createCourse({...existing, ...fields});
      if (!updated) { showToast('课程名称不能为空'); return; }
      updated.id = existing.id;            // 保留身份：删除/编辑按 id 关联
      updated.importedAt = existing.importedAt;
      next = courses.map(c => c.id === existing.id ? updated : c);
    } else {
      const created = window.ShixuCourses.createCourse(fields);
      if (!created) { showToast('课程名称不能为空'); return; }
      next = [...courses, created];
    }
    if (!saveCourses(window.ShixuCourses.normalizeCourses(next))) return;
    // 课程变更立即反映到今天/日程：新增的课补进窗口，改期/改周的课替换旧任务。
    saveTasks(syncCourseTasks(tasks));
    closeCourseModal();
    render();
    showToast(existing ? '课程已更新' : '课程已加入课表');
  }

  fillPeriodOptions();
  $('#course-modal-close').addEventListener('click', closeCourseModal);
  $('#course-cancel').addEventListener('click', closeCourseModal);
  courseModal.addEventListener('click', event => { if (event.target === courseModal) closeCourseModal(); });
  courseForm.addEventListener('submit', saveCourseForm);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !courseModal.hidden) closeCourseModal();
  });
  function closeCourseDetail() {
    const detail = $('#course-detail');
    if (detail) detail.hidden = true;
    const backdrop = $('#course-detail-backdrop');
    if (backdrop) backdrop.hidden = true;
  }
  $('#record-day-switch').addEventListener('click', event => {
    const chip = event.target.closest('[data-record-day]');
    if (!chip) return;
    recordDayFilter = chip.dataset.recordDay;
    renderRecords();
  });
  $('#record-list').addEventListener('click', event => {
    const target = event.target.closest('[data-record-action]');
    const card = event.target.closest('[data-record-id]');
    if (!target || !card) return;
    const action = target.dataset.recordAction;
    const id = card.dataset.recordId;
    if (action === 'toggle-expand') {
      expandedRecordId = expandedRecordId === id ? null : id;
      pendingDeleteRecordId = null;
      renderRecords();
    } else if (action === 'edit') {
      editingRecordId = id; expandedRecordId = id; pendingDeleteRecordId = null;
      renderRecords();
      $('#record-edit-input')?.focus();
    } else if (action === 'cancel-edit') {
      editingRecordId = null;
      renderRecords();
    } else if (action === 'save-edit') {
      const value = $('#record-edit-input')?.value || '';
      if (!value.trim()) { showToast('记录内容不能为空'); return; }
      const truncated = value.replace(/\r\n/g, '\n').trim().length > window.ShixuRecords.MAX_LENGTH;
      if (!saveRecords(window.ShixuRecords.updateRecord(records, id, value))) return;
      editingRecordId = null;
      renderRecords(); showToast(truncated ? `记录最多 ${window.ShixuRecords.MAX_LENGTH} 字，已截断保存` : '记录已更新');
    } else if (action === 'delete') {
      if (pendingDeleteRecordId !== id) { pendingDeleteRecordId = id; renderRecords(); return; }
      if (!saveRecords(window.ShixuRecords.deleteRecord(records, id))) return;
      pendingDeleteRecordId = null;
      if (editingRecordId === id) editingRecordId = null;
      if (expandedRecordId === id) expandedRecordId = null;
      renderRecords(); showToast('记录已删除');
    }
  });
  const importFile = $('#import-file');
  importFile.addEventListener('change', async () => {
    const file = importFile.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const rows = Array.isArray(data) ? data : Array.isArray(data?.tasks) ? data.tasks : [];
      const rawRecords = Array.isArray(data?.records) ? data.records : [];
      if (!Array.isArray(rows) && !rawRecords.length) throw new Error('Expected a task array');
      const imported = rows.flatMap(raw => {
        if (!raw || typeof raw !== 'object') return [];
        const title = String(raw.title ?? '').trim();
        const date = String(raw.date ?? '');
        if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(new Date(`${date}T12:00:00`).getTime())) return [];
        const time = String(raw.time ?? '');
        const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
        const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
        const task = {
          id: String(raw.id || `import-${uid()}`), title: title.slice(0, 120),
          note: String(raw.note ?? '').slice(0, 300), date,
          time: /^\d{2}:\d{2}$/.test(time) ? time : '',
          category: ['工作', '生活', '学习'].includes(raw.category) ? raw.category : '学习',
          priority: ['high', 'medium', 'low'].includes(raw.priority) ? raw.priority : 'medium',
          done: raw.done === true, createdAt, updatedAt
        };
        if (task.done && Number.isFinite(raw.completedAt)) task.completedAt = raw.completedAt;
        return [task];
      });
      if (!imported.length && !rawRecords.length) throw new Error('No valid tasks found');
      const incomingRecords = window.ShixuRecords.normalizeRecords(rawRecords);
      const result = mergeImportedTasks(tasks, imported);
      const recordResult = window.ShixuRecords.mergeRecords(records, incomingRecords);
      const taskLine = `任务：新增 ${result.added} / 更新 ${result.updated} / 跳过 ${result.skipped}`;
      const recordLine = `记录：新增 ${recordResult.added} / 更新 ${recordResult.updated} / 跳过 ${recordResult.skipped}`;
      if (!result.added && !result.updated && !recordResult.added && !recordResult.updated) {
        showToast(`没有新的导入内容。${taskLine}；${recordLine}`); return;
      }
      if (!window.confirm(`准备合并导入（现有数据不会被替换或删除）。\n${taskLine}\n${recordLine}\n是否继续？`)) return;
      saveTasks(result.tasks);
      if (incomingRecords.length) saveRecords(recordResult.records);
      render();
      showToast(`导入完成。${taskLine}；${recordLine}`);
    } catch (_) {
      showToast('导入失败，请选择有效的拾序 JSON 文件');
    } finally {
      importFile.value = '';
    }
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !modal.hidden) closeModal(); });

  // 课表导入桥：Android CourseImportActivity 提取的课表 HTML 由此进入解析与合并。
  window.ShixuCourseBridge = {
    importHtml(html) { return importCourseHtml(String(html || '')); }
  };

  // 调试日志：Android 壳内写入 logcat（ShixuDebugNative），浏览器里退化为 console。
  function dbg(message) {
    const text = String(message);
    try { window.ShixuDebugNative?.log?.(text); } catch (_) {}
    try { console?.log?.('[Shixu]', text); } catch (_) {}
  }

  function importCourseHtml(html) {
    dbg(`importCourseHtml invoked, htmlLength=${String(html || '').length}`);
    if (!html) { showToast('没有收到课表内容'); return {added:0, updated:0, skipped:0}; }
    const parsed = window.ShixuCourseImport.parseCourseHtml(html);
    dbg(`parsed=${parsed.length} ${parsed.slice(0, 3).map(c => `${c.title}@w${c.weekday}`).join(',')}`);
    if (!parsed.length) { showToast('没有解析到课程，请确认已打开课表页'); return {added:0, updated:0, skipped:0}; }
    // 课程先入课程表（ShixuCourses.createCourse 规范字段），再生成周期提醒任务。
    // id 用内容哈希（stableCourseId）而非随机 UUID：同一课表重复导入会落到同一条记录，
    // mergeCourses 按 id 合并为更新而不是追加，杜绝"2 门重叠"这类重复记录。
    const courseEntries = parsed.map(raw => {
      const course = window.ShixuCourses.createCourse(raw);
      if (course) course.id = window.ShixuCourseImport.stableCourseId(course);
      return course;
    }).filter(Boolean);
    if (!courseEntries.length) { showToast('课表解析结果为空'); return {added:0, updated:0, skipped:0}; }
    // 校验预览（晴课表模式）：导入前展示统计 + 问题清单，让用户确认再提交。
    const report = validateCourseEntries(courseEntries);
    if (!window.confirm(formatImportPreview(report))) {
      dbg('import cancelled by user');
      return {added:0, updated:0, skipped:0};
    }
    // 学期当前周：优先从教务系统页面文本提取（"第 N 周" / "共 N 周"），提取不到由用户确认。
    const weekMatch = String(html).match(/第\s*(\d+)\s*周/);
    const suggestedWeek = weekMatch ? Number(weekMatch[1]) : 0;
    const input = window.prompt(
      `当前是学期第几周？（用于过滤课程：单双周课只在对应周显示）`,
      suggestedWeek ? String(suggestedWeek) : (termWeek || '')
    );
    if (input === null) { dbg('import cancelled by user'); return {added:0, updated:0, skipped:0}; }
    const confirmedWeek = Number(input);
    if (!(confirmedWeek >= 1 && confirmedWeek <= 25)) {
      showToast('周次无效，已取消导入');
      return {added:0, updated:0, skipped:0};
    }
    termWeek = confirmedWeek;
    termWeekKnown = true;
    try { localStorage.setItem(COURSE_WEEK_KEY, JSON.stringify(termWeek)); } catch (_) {}
    courseWeek = termWeek;
    // 学期锚点：页面文本提取总周数（"共 N 周"），起始日期由用户确认（学期第 1 周周一）。
    const totalMatch = String(html).match(/共\s*(\d+)\s*周/);
    if (totalMatch) termTotalWeeks = Math.min(25, Math.max(1, Number(totalMatch[1])));
    const termStartInput = window.prompt(
      `学期第 1 周周一是哪天？（用于导出日历和周标签日期范围，格式 2026-09-07）`,
      termStartISO || ''
    );
    if (termStartInput !== null && /^\d{4}-\d{2}-\d{2}$/.test(termStartInput.trim())) {
      termStartISO = termStartInput.trim();
      try {
        localStorage.setItem(TERM_START_KEY, JSON.stringify(termStartISO));
        localStorage.setItem(TERM_WEEKS_KEY, JSON.stringify(termTotalWeeks));
      } catch (_) {}
    }
    dbg(`termWeek=${termWeek} (source=${suggestedWeek ? 'page' : 'prompt'})`);
    const courseMerge = window.ShixuCourses.mergeCourses(courses, courseEntries);
    // 清理旧变体记录：同标题+教师+地点但星期不同的本地记录（如体育曾误存周三），
    // 以新导入记录为准，避免"N 门重叠"假重叠。
    // normalizeCourses 再按内容去重一遍：旧版本随机 id 留下的同内容副本在这里折叠。
    const incomingKey = new Set(courseEntries.map(c => `${c.title}|${c.teacher}|${c.location}`));
    const prunedCourses = window.ShixuCourses.normalizeCourses(courseMerge.courses.filter(c =>
      !incomingKey.has(`${c.title}|${c.teacher}|${c.location}`) ||
      courseEntries.some(n => n.title === c.title && n.weekday === c.weekday)
    ));
    saveCourses(prunedCourses);
    // 课程字段修正后稳定 id 会变，旧课程任务（如体育误排在周三）会残留并污染"今天/日程"页——
    // syncCourseTasks 按新课程重建今天起一个窗口内的任务，窗口外旧记录与完成状态按 id 保留。
    // 重新导入 = 用户以新课表为准：清掉"手动删过的课程任务"墓碑，让新课表完整生效。
    courseTaskSkip = new Set();
    try { localStorage.removeItem(COURSE_TASK_SKIP_KEY); } catch (_) {}
    const previousCourseIds = new Set(tasks.filter(task => task.source === 'course-import').map(task => String(task.id)));
    const syncedTasks = syncCourseTasks(tasks);
    const addedTasks = syncedTasks.filter(task => task.source === 'course-import' && !previousCourseIds.has(String(task.id))).length;
    saveTasks(syncedTasks);
    render();
    showToast(`课表导入完成：课程新增 ${courseMerge.added} / 课程任务新增 ${addedTasks}`);
    return {courses: courseMerge, tasks: {added: addedTasks}};
  }

  /**
   * 课表 → 今天/日程任务同步。
   * 课程任务按"稳定课程 id + 日期"逐日展开（见 course-import.js expandCourseTasks），
   * 每次重建今天起一个窗口内的课程任务；窗口内已勾掉的课按 id 保留完成状态，
   * 课程删除/改期后旧任务随之消失。窗口之前的历史课程任务一并清理——
   * 它们只会被算进"过期"计数，课程历史由课表页本身承担。
   */
  function syncCourseTasks(list = tasks) {
    const generated = window.ShixuCourseImport.expandCourseTasks(
      courses, todayISO, COURSE_TASK_WINDOW_DAYS,
      {termStartISO, termWeek: termWeekKnown ? termWeek : 0, todayISO}
    ).filter(task => !courseTaskSkip.has(String(task.id)));
    const previous = new Map();
    for (const task of list) {
      if (task && task.source === 'course-import') previous.set(String(task.id), task);
    }
    const nextCourseTasks = generated.map(task => {
      const old = previous.get(String(task.id));
      if (!old) return task;
      const done = old.done === true;
      return {
        ...task,
        done,
        completedAt: done ? (Number.isFinite(old.completedAt) ? old.completedAt : null) : null,
        createdAt: Number.isFinite(old.createdAt) ? old.createdAt : task.createdAt
      };
    });
    const kept = list.filter(task => !task || task.source !== 'course-import');
    return [...kept, ...nextCourseTasks];
  }

  // 导入校验：字段完整性 + 冲突检测（晴课表模式的核心环节）。
  function validateCourseEntries(entries) {
    const issues = [];
    const withWeekday = entries.filter(c => c.weekday >= 1 && c.weekday <= 7);
    for (const course of entries) {
      if (!course.teacher) issues.push({type: 'missing-teacher', course});
      if (!course.location) issues.push({type: 'missing-location', course});
    }
    // 导入时冲突检测：同星期 + 节次区间相交 + 周次集合相交 = 冲突（导入不拒绝但要提示）。
    // 判定放在 courses.js（findConflicts），与课程数据层共用同一口径，避免两处漂移；
    // 只看节次会把单双周分班误报成冲突：同一时段但周次不相交的两门课实际上不冲突。
    const conflicts = window.ShixuCourses.findConflicts(withWeekday);
    return {total: entries.length, withWeekday: withWeekday.length, issues, conflicts};
  }

  function formatImportPreview(report) {
    const lines = [
      `解析到 ${report.total} 门课程（${report.withWeekday} 门有固定星期）`,
      ''
    ];
    if (report.issues.length) {
      lines.push(`⚠ 字段缺失 ${report.issues.length} 项：`);
      for (const issue of report.issues.slice(0, 5)) {
        const what = issue.type === 'missing-teacher' ? '缺教师' : '缺地点';
        lines.push(`  · ${issue.course.title}（${what}）`);
      }
      if (report.issues.length > 5) lines.push(`  …还有 ${report.issues.length - 5} 项`);
      lines.push('');
    }
    if (report.conflicts.length) {
      lines.push(`⚠ 时间冲突 ${report.conflicts.length} 组：`);
      for (const [a, b] of report.conflicts.slice(0, 5)) {
        lines.push(`  · ${a.title} 与 ${b.title}（周${a.weekday} 第${a.period}-${a.endPeriod}节）`);
      }
      if (report.conflicts.length > 5) lines.push(`  …还有 ${report.conflicts.length - 5} 组`);
      lines.push('');
    }
    lines.push('确认导入？（合并不覆盖，已有课程保留）');
    return lines.join('\n');
  }

  // AppFunctions 桥接层：原生任务桥（原 AgentBridge 的角色）经此读写任务。
  // 每个方法接收参数对象和 callbackId，执行后通过 window.ShixuAppFunctionNative 回传 JSON。
  window.ShixuAgentBridge = {
    getTasks: () => tasks.map(task => ({...task})),
    getToday: () => todayISO,
    addTask(task) {
      const item = {
        id: uid(), title: String(task.title || '').trim().slice(0, 120),
        note: String(task.note || '').trim().slice(0, 300),
        date: /^\d{4}-\d{2}-\d{2}$/.test(task.date || '') ? task.date : todayISO,
        time: /^\d{2}:\d{2}$/.test(task.time || '') ? task.time : '',
        category: ['工作', '生活', '学习'].includes(task.category) ? task.category : '生活',
        priority: ['high', 'medium', 'low'].includes(task.priority) ? task.priority : 'medium',
        done: false, createdAt: Date.now(), updatedAt: Date.now()
      };
      if (!item.title) return false;
      tasks = [item, ...tasks];
      if (!saveTasks()) return false;
      render(); return item;
    },
    updateTask(id, updates) {
      const existing = tasks.find(task => task.id === id);
      if (!existing) return false;
      const next = {
        ...existing,
        ...(typeof updates.title === 'string' ? {title: updates.title.trim().slice(0, 120)} : {}),
        ...(typeof updates.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(updates.date) ? {date: updates.date} : {}),
        ...(typeof updates.time === 'string' && (updates.time === '' || /^\d{2}:\d{2}$/.test(updates.time)) ? {time: updates.time} : {}),
        ...(typeof updates.note === 'string' ? {note: updates.note.trim().slice(0, 300)} : {}),
        updatedAt: Date.now()
      };
      tasks = tasks.map(task => task.id === id ? next : task);
      if (!saveTasks()) return false;
      render(); return next;
    },
    deleteTask(id) {
      const existing = tasks.find(task => task.id === id);
      if (!existing) return false;
      tasks = tasks.filter(task => task.id !== id);
      // 与 UI 删除同语义：课程任务删掉后记墓碑，否则下次课表同步会按课程把它重建出来。
      if (existing.source === 'course-import') rememberSkippedCourseTask(id);
      if (!saveTasks()) return false;
      render(); return {...existing};
    },
    toggleTask: id => toggleTask(id),
    showToast: message => showToast(message),
    // ── 记录 / 课程：AppFunctions 通过这里读写，避免绕过 save* 的失败处理 ──
    getRecords: () => records.map(record => ({...record})),
    addRecord(content, source = 'manual') {
      const entry = window.ShixuRecords.createRecord(content, {source});
      if (!entry) return false;
      if (!saveRecords([entry, ...records])) return false;
      render(); return entry;
    },
    deleteRecord(id) {
      const existing = records.find(record => record.id === id);
      if (!existing) return false;
      if (!saveRecords(window.ShixuRecords.deleteRecord(records, id))) return false;
      render(); return {...existing};
    },
    getCourses: () => courses.map(course => ({...course})),
    getTermWeek: () => currentTermWeek(),
    addCourse(fields) {
      const created = window.ShixuCourses.createCourse(fields);
      if (!created) return false;
      if (!saveCourses(window.ShixuCourses.normalizeCourses([...courses, created]))) return false;
      // 课程变更立即反映到今天/日程（与课程编辑弹层同一路径）。
      saveTasks(syncCourseTasks(tasks));
      render(); return created;
    },
    deleteCourse(id) {
      const existing = courses.find(course => course.id === id);
      if (!existing) return false;
      if (!saveCourses(window.ShixuCourses.deleteCourse(courses, id))) return false;
      // syncCourseTasks 从 courses 重建课程任务，删掉的课会随之从今天/日程移除。
      saveTasks(syncCourseTasks(tasks));
      render(); return {...existing};
    }
  };
  // ── AppFunctions 桥接层 ──────────────────────────────────────
  // 由 Android 原生层（TaskBridge）通过 evaluateJavascript 调用。
  // 每个方法接收参数对象和 callbackId，执行后通过 window.ShixuAppFunctionNative 回传 JSON 结果。
  // 浏览器环境下（ShixuAppFunctionNative 不存在）静默返回，App 内功能不受影响。
  // 统一走 AgentBridge：它是任务读写的唯一入口（含保存/渲染/墓碑），
  // 直接操作外层 tasks 会绕过 saveTasks 的失败处理。
  const bridge = window.ShixuAgentBridge;
  window.ShixuAppFunctionBridge = {
    createTask(params, callbackId) {
      const item = bridge.addTask({
        title: String(params.title || '').slice(0, 120),
        date: /^\d{4}-\d{2}-\d{2}$/.test(params.date || '') ? params.date : null,
        time: /^\d{2}:\d{2}$/.test(params.time || '') ? params.time : '',
        category: ['工作', '生活', '学习'].includes(params.category) ? params.category : '生活',
        priority: ['high', 'medium', 'low'].includes(params.priority) ? params.priority : 'medium'
      });
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(
        item ? {success:true,message:`已创建「${item.title}」`,taskId:item.id,taskTitle:item.title}
             : {success:false,message:'创建失败（存储空间不足或标题为空）'}
      ));
    },
    completeTask(params, callbackId) {
      const query = String(params.query || '').trim();
      if (query.length < 2) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:'关键词至少 2 个字符'})); return; }
      const tasks = bridge.getTasks();
      const candidates = tasks.filter(t => t.title.toLowerCase().includes(query.toLowerCase()));
      const eligible = candidates.filter(t => !t.done);
      if (eligible.length === 1) {
        bridge.toggleTask(eligible[0].id);
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:true,message:`已完成「${eligible[0].title}」`,taskId:eligible[0].id,taskTitle:eligible[0].title}));
      } else if (eligible.length > 1) {
        const titles = eligible.map((t, i) => `${i + 1}.「${t.title}」`).join('、');
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:`找到 ${eligible.length} 项匹配，请用更具体的关键词：${titles}`}));
      } else {
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:candidates.length ? '该任务已完成' : `未找到匹配「${query}」的任务`}));
      }
    },
    reopenTask(params, callbackId) {
      const query = String(params.query || '').trim();
      if (query.length < 2) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:'关键词至少 2 个字符'})); return; }
      const tasks = bridge.getTasks();
      const candidates = tasks.filter(t => t.title.toLowerCase().includes(query.toLowerCase()));
      const eligible = candidates.filter(t => t.done);
      if (eligible.length === 1) {
        bridge.toggleTask(eligible[0].id);
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:true,message:`已恢复「${eligible[0].title}」`,taskId:eligible[0].id,taskTitle:eligible[0].title}));
      } else if (eligible.length > 1) {
        const titles = eligible.map((t, i) => `${i + 1}.「${t.title}」`).join('、');
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:`找到 ${eligible.length} 项匹配，请用更具体的关键词：${titles}`}));
      } else {
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:candidates.length ? '该任务已是待办状态' : `未找到匹配「${query}」的任务`}));
      }
    },
    postponeTask(params, callbackId) {
      const query = String(params.query || '').trim();
      if (query.length < 2) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:'关键词至少 2 个字符'})); return; }
      const tasks = bridge.getTasks();
      const candidates = tasks.filter(t => t.title.toLowerCase().includes(query.toLowerCase()));
      const target = candidates.find(t => !t.done && t.date < bridge.getToday());
      if (target) {
        bridge.updateTask(target.id, {date: bridge.getToday()});
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:true,message:`已将「${target.title}」顺延到今天`,taskId:target.id,taskTitle:target.title}));
      } else {
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:candidates.length ? '该任务没有逾期，无需顺延' : `未找到匹配「${query}」的任务`}));
      }
    },
    updateTask(params, callbackId) {
      const query = String(params.query || '').trim();
      if (query.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(params.date || '')) {
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:'关键词至少 2 个字符且日期格式为 YYYY-MM-DD'}));
        return;
      }
      const tasks = bridge.getTasks();
      const candidates = tasks.filter(t => t.title.toLowerCase().includes(query.toLowerCase()));
      const target = candidates.find(t => t.title.toLowerCase() === query.toLowerCase()) || candidates[0];
      if (!target) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:`未找到匹配「${query}」的任务`})); return; }
      bridge.updateTask(target.id, {date: params.date, ...(params.time ? {time: params.time} : {})});
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:true,message:`已将「${target.title}」改到 ${params.date}${params.time ? ' ' + params.time : ''}`,taskId:target.id,taskTitle:target.title}));
    },
    deleteTask(params, callbackId) {
      const query = String(params.query || '').trim();
      if (query.length < 2) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:'关键词至少 2 个字符'})); return; }
      const tasks = bridge.getTasks();
      const candidates = tasks.filter(t => t.title.toLowerCase().includes(query.toLowerCase()));
      if (candidates.length === 1) {
        const deleted = bridge.deleteTask(candidates[0].id);
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(
          deleted ? {success:true,message:`已删除「${deleted.title}」`,taskId:candidates[0].id,taskTitle:candidates[0].title}
                 : {success:false,message:'删除失败（存储空间不足）'}
        ));
      } else if (candidates.length > 1) {
        const titles = candidates.map((t, i) => `${i + 1}.「${t.title}」`).join('、');
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:`找到 ${candidates.length} 项匹配，请用更具体的关键词：${titles}`}));
      } else {
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false,message:`未找到匹配「${query}」的任务`}));
      }
    },
    searchTasks(params, callbackId) {
      const query = String(params.query || '').trim().toLocaleLowerCase();
      if (query.length < 2) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify([])); return; }
      const tasks = bridge.getTasks()
        .filter(t => `${t.title} ${t.note || ''}`.toLocaleLowerCase().includes(query))
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99'));
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(tasks.map(toTaskSummary)));
    },
    listTasks(params, callbackId) {
      let tasks = bridge.getTasks();
      if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) tasks = tasks.filter(t => t.date === params.date);
      const status = params.status || 'all';
      if (status === 'pending') tasks = tasks.filter(t => !t.done);
      else if (status === 'completed') tasks = tasks.filter(t => t.done);
      tasks.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99'));
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(tasks.map(toTaskSummary)));
    },
    getWeekSchedule(params, callbackId) {
      const today = bridge.getToday();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(params.startDate || '') ? params.startDate : today;
      const start = new Date(`${date}T12:00:00`);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      const toISO = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      const weekStart = toISO(start);
      const weekEnd = (() => { const d = new Date(`${weekStart}T12:00:00`); d.setDate(d.getDate()+6); return toISO(d); })();
      const tasks = bridge.getTasks()
        .filter(t => t.date >= weekStart && t.date <= weekEnd)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99'));
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(tasks.map(toTaskSummary)));
    },
    getTodaySummary(params, callbackId) {
      const todayISO = bridge.getToday();
      const tasks = bridge.getTasks().filter(t => t.date === todayISO);
      tasks.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
      const completed = tasks.filter(t => t.done).length;
      const result = {
        total: tasks.length,
        completed,
        pending: tasks.length - completed,
        completionRate: tasks.length ? Math.round(completed / tasks.length * 100) : 0,
        tasks: tasks.map(toTaskSummary)
      };
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(result));
    },
    // ── 记录 ────────────────────────────────────────────────
    createRecord(params, callbackId) {
      const entry = bridge.addRecord(String(params.content || ''), 'agent');
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(
        entry ? {success:true, message:'记录已保存', recordId:entry.id, content:entry.content}
              : {success:false, message:'记录内容为空或存储空间不足'}
      ));
    },
    searchRecords(params, callbackId) {
      const query = String(params.query || '').trim().toLocaleLowerCase();
      if (query.length < 1) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify([])); return; }
      const list = window.ShixuRecords.sortNewestFirst(
        window.ShixuRecords.searchRecords(bridge.getRecords(), query));
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(list.map(toRecordSummary)));
    },
    listRecords(params, callbackId) {
      let list = bridge.getRecords();
      if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
        list = list.filter(r => recordDayOf(r.createdAt) === params.date);
      }
      const limit = Math.min(100, Math.max(1, Number(params.limit) || 20));
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(
        window.ShixuRecords.sortNewestFirst(list).slice(0, limit).map(toRecordSummary)));
    },
    deleteRecord(params, callbackId) {
      const query = String(params.query || '').trim();
      if (query.length < 2) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false, message:'关键词至少 2 个字符'})); return; }
      const matched = bridge.getRecords()
        .filter(r => r.content.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
      if (matched.length === 1) {
        const deleted = bridge.deleteRecord(matched[0].id);
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(
          deleted ? {success:true, message:'记录已删除', recordId:matched[0].id, content:matched[0].content}
                  : {success:false, message:'删除失败（存储空间不足）'}));
      } else if (matched.length > 1) {
        const previews = matched.slice(0, 3).map((r, i) => `${i + 1}.「${r.content.slice(0, 20)}」`).join('、');
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false, message:`找到 ${matched.length} 条匹配，请用更具体的关键词：${previews}`}));
      } else {
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false, message:`未找到包含「${query}」的记录`}));
      }
    },
    // ── 课程 ────────────────────────────────────────────────
    getTodayCourses(params, callbackId) {
      const weekday = new Date(`${bridge.getToday()}T12:00:00`).getDay() || 7;
      const week = bridge.getTermWeek();
      // 周次未知（0）时不过滤：拿 1 去过滤会让双周课在今天整门消失。
      const list = bridge.getCourses()
        .filter(c => c.weekday === weekday && c.period > 0 && (!(week > 0) || window.ShixuCourses.isInWeek(c, week)))
        .sort((a, b) => a.period - b.period);
      const periodTimes = window.ShixuCourses.periodTimeMap(bridge.getCourses());
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(list.map(c => toCourseSummary(c, periodTimes))));
    },
    getWeekTimetable(params, callbackId) {
      const week = Math.min(25, Math.max(1, Number(params.week) || bridge.getTermWeek() || 1));
      const all = bridge.getCourses();
      const groups = window.ShixuCourses.weekTimetable(all, week);
      const periodTimes = window.ShixuCourses.periodTimeMap(all);
      const flat = groups.flatMap(group => group.items.map(c => toCourseSummary(c, periodTimes)));
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(flat));
    },
    listCourses(params, callbackId) {
      const query = String(params.query || '').trim().toLocaleLowerCase();
      let list = bridge.getCourses();
      if (query) {
        list = list.filter(c => `${c.title} ${c.teacher} ${c.location}`.toLocaleLowerCase().includes(query));
      }
      list = list.slice().sort((a, b) => (a.weekday || 8) - (b.weekday || 8) || a.period - b.period);
      const periodTimes = window.ShixuCourses.periodTimeMap(bridge.getCourses());
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(list.map(c => toCourseSummary(c, periodTimes))));
    },
    createCourse(params, callbackId) {
      const weekday = Math.min(7, Math.max(0, Math.round(Number(params.weekday)) || 0));
      const period = Math.min(20, Math.max(0, Math.round(Number(params.period)) || 0));
      const endPeriod = Math.max(period, Math.min(20, Math.round(Number(params.endPeriod)) || period));
      const created = bridge.addCourse({
        title: String(params.title || '').slice(0, 120),
        teacher: String(params.teacher || '').slice(0, 60),
        location: String(params.location || '').slice(0, 60),
        weekday, period, endPeriod,
        weeks: String(params.weeks || '').slice(0, 30),
        startTime: String(params.startTime || ''),
        endTime: String(params.endTime || '')
      });
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(
        created ? {success:true, message:`已添加课程「${created.title}」`, courseId:created.id, courseTitle:created.title}
                : {success:false, message:'课程名称不能为空或存储空间不足'}
      ));
    },
    deleteCourse(params, callbackId) {
      const query = String(params.query || '').trim();
      if (query.length < 2) { window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false, message:'关键词至少 2 个字符'})); return; }
      const matched = bridge.getCourses()
        .filter(c => c.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
      if (matched.length === 1) {
        const deleted = bridge.deleteCourse(matched[0].id);
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(
          deleted ? {success:true, message:`已删除课程「${deleted.title}」，对应课程任务一并移除`, courseId:matched[0].id, courseTitle:matched[0].title}
                  : {success:false, message:'删除失败（存储空间不足）'}));
      } else if (matched.length > 1) {
        const titles = matched.map((c, i) => `${i + 1}.「${c.title}」`).join('、');
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false, message:`找到 ${matched.length} 门匹配，请用更具体的名称：${titles}`}));
      } else {
        window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify({success:false, message:`未找到名称包含「${query}」的课程`}));
      }
    },
    // ── 任务查询补充 ────────────────────────────────────────
    getOverdueTasks(params, callbackId) {
      const today = bridge.getToday();
      const list = bridge.getTasks()
        .filter(t => !t.done && t.date < today)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99:99').localeCompare(b.time || '99:99'));
      window.ShixuAppFunctionNative?.callback?.(callbackId, JSON.stringify(list.map(toTaskSummary)));
    }
  };
  // AppFunction 返回给原生层的记录/课程摘要（字段与 Kotlin 的 @AppFunctionSerializable 一一对应）。
  function toRecordSummary(record) {
    const d = new Date(record.createdAt);
    const pad2 = n => String(n).padStart(2, '0');
    return {
      id: record.id,
      content: record.content,
      createdAt: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
      source: record.source || 'manual'
    };
  }
  // 课程摘要：除原始字段外附带可读标签。教务网格导入的课只有节次号没有钟点，
  // 若不翻译成"上午 第1-2节"，系统级 AI 只能看到裸数字，回答不了"什么时候上课"。
  // periodTimes 由调用方从整份课程列表推导（同节次有其他课带时间时可借用作参考）。
  function toCourseSummary(course, periodTimes = {}) {
    const weekdayLabels = ['未标注', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const display = window.ShixuCourses.courseDisplay(course, periodTimes);
    return {
      id: course.id,
      title: course.title,
      teacher: course.teacher || '',
      location: display.locationLabel === '未标注' ? '' : display.locationLabel,
      locationLabel: display.locationLabel,
      weekday: course.weekday || 0,
      weekdayLabel: weekdayLabels[course.weekday] || '未标注',
      period: course.period || 0,
      endPeriod: course.endPeriod || course.period || 0,
      periodLabel: display.periodLabel,
      daypartLabel: display.daypartLabel,
      weeks: course.weeks || '',
      startTime: course.startTime || '',
      endTime: course.endTime || '',
      timeLabel: display.timeLabel,
      scheduleLabel: display.scheduleLabel
    };
  }
  // 任务摘要：课程任务把节次/地点放在 note 里，不给 note 的话 AI 只看到标题和空时间。
  function toTaskSummary(task) {
    return {
      id: task.id, title: task.title, date: task.date, time: task.time || null,
      note: task.note || '', category: task.category, priority: task.priority, done: task.done
    };
  }
  // 新版本提示：检测到 waiting worker 时才出现，点击 skipWaiting 后刷新；不做自动刷新。
  function showUpdateHint(registration) {
    if (document.querySelector('#sw-update')) return;
    const bar = document.createElement('button');
    bar.type = 'button'; bar.id = 'sw-update'; bar.className = 'sw-update'; bar.textContent = '有新版本，点此刷新';
    bar.addEventListener('click', () => {
      const waiting = registration.waiting || registration.installing;
      if (!waiting) { location.reload(); return; }
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once:true});
      waiting.postMessage({type:'SKIP_WAITING'});
    });
    document.body.appendChild(bar);
  }
  setView('today');
  // 启动即推一次快照：上次关闭 App 后跨过了午夜/进入新的一周时，组件数据需要跟上；
  // 从后台切回也重推一次（页面可能挂了好几天，todayISO 是加载时的常量）。
  pushWidgetSnapshot();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pushWidgetSnapshot();
  });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').then(registration => {
      const offered = () => { if (navigator.serviceWorker.controller) showUpdateHint(registration); };
      if (registration.waiting) offered();
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') offered(); });
      });
    }).catch(() => {}));
  }
})();
