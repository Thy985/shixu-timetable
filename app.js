(() => {
  'use strict';
  const STORAGE_KEY = 'shixu.tasks.v1';
  // 数据结构版本：任务存储 key 保持不变，另存一个数值版本号，为后续迁移留口子。
  const SCHEMA_KEY = 'shixu.schema.v1';
  const SCHEMA_VERSION = 2;
  const RECORDS_KEY = 'shixu.records.v1';
  const AGENT_MEMORY_KEY = 'shixu.agent.memory.v1';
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
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); markSchema(); return true; }
    catch (_) { showToast('设备存储空间不足，清单暂未保存'); return false; }
  }
  function saveRecords(next = records) {
    records = next;
    try { localStorage.setItem(RECORDS_KEY, JSON.stringify(records)); markSchema(); return true; }
    catch (_) { showToast('设备存储空间不足，记录暂未保存'); return false; }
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
    // 记录可能由 Agent 直接写入存储；切回记录页时重新读取，避免显示旧数据。
    if (view === 'records') records = window.ShixuRecords.normalizeRecords(readJSON(RECORDS_KEY, []));
    $$('.nav-item, .mobile-nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === view));
    document.body.classList.toggle('agent-mode', view === 'agent');
    document.body.classList.toggle('records-mode', view === 'records');
    $('#agent-page').hidden = view !== 'agent';
    $('#records-page').hidden = view !== 'records';
    $('#records-back').hidden = view !== 'list';
    $('#mobile-add').hidden = view === 'records';
    $('#agent-settings-btn').hidden = view !== 'agent';
    $('#agent-back-btn').hidden = view !== 'agent';
    $('#agent-open-btn').hidden = view !== 'today';
    const copy = {
      today: ['今天', '把注意力留给眼前这一件事。'],
      schedule: ['日程', '连续七天安排清楚，也给每一天留点余地。'],
      list: ['清单', '待办和已完成的事，都在这里。'],
      records: ['记录', '随手记下，之后再整理。'],
      agent: ['Agent', '和你的日程搭档一起看安排、做规划。']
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
    window.ShixuAgent?.refresh();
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
          <span class="record-meta"><span class="record-time">${safe(recordDayLabel(recordDayOf(entry.createdAt)))} ${safe(recordClock(entry.createdAt))}</span>${entry.source === 'agent' ? '<span class="record-source">Agent</span>' : ''}</span>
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
    saveTasks(); render(); showToast('任务已删除');
  }

  $$('.nav-item, .mobile-nav-item').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  $('#agent-open-btn').addEventListener('click', () => setView('agent'));
  $('#agent-back-btn').addEventListener('click', () => setView('today'));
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
  $('#mobile-add').addEventListener('click', () => openModal());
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
  $('#export-btn').addEventListener('click', () => {
    const payload = {
      app: '拾序', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(),
      tasks, records, memory: localStorage.getItem(AGENT_MEMORY_KEY) || ''
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type:'application/json'});
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `拾序清单-${todayISO}.json`; link.click(); URL.revokeObjectURL(link.href);
    showToast('清单已导出为 JSON 文件');
  });
  const importFile = $('#import-file');
  $('#import-btn').addEventListener('click', () => importFile.click());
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
      render(); showToast('已由 Agent 加入清单'); return item;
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
      render(); showToast('已由 Agent 更新任务'); return next;
    },
    deleteTask(id) {
      const existing = tasks.find(task => task.id === id);
      if (!existing) return false;
      tasks = tasks.filter(task => task.id !== id);
      if (!saveTasks()) return false;
      render(); showToast('已由 Agent 删除任务'); return {...existing};
    },
    toggleTask: id => toggleTask(id),
    showToast: message => showToast(message)
  };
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
  render();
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
