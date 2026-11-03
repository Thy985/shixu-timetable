(() => {
  'use strict';
  const STORAGE_KEY = 'shixu.tasks.v1';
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
  function loadTasks() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(parsed)) return parsed;
    } catch (_) { /* Restore a clean starter list if local data is unreadable. */ }
    const seeded = seedTasks();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }

  let tasks = loadTasks();
  let view = 'today';
  let listStatus = 'pending';
  let activeFilter = '全部';
  let searchText = '';
  let sortByPriority = true;
  let editingId = null;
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
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); return true; }
    catch (_) { showToast('设备存储空间不足，清单暂未保存'); return false; }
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
    $$('.nav-item, .mobile-nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === view));
    document.body.classList.toggle('agent-mode', view === 'agent');
    $('#agent-page').hidden = view !== 'agent';
    $('#agent-settings-btn').hidden = view !== 'agent';
    $('#agent-back-btn').hidden = view !== 'agent';
    $('#agent-open-btn').hidden = view !== 'today';
    const copy = {
      today: ['今天', '把注意力留给眼前这一件事。'],
      schedule: ['日程', '连续七天安排清楚，也给每一天留点余地。'],
      list: ['清单', '待办和已完成的事，都在这里。'],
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
    const noteMarkup = task.note ? `<p class="task-note">${safe(task.note)}</p>` : '';
    return `<article class="task-card${task.done ? ' is-done' : ''}" data-id="${safe(task.id)}" style="animation-delay:${Math.min(index * 30, 180)}ms">
      <button class="task-check" data-action="toggle" aria-label="${task.done ? '标记为未完成' : '完成任务'}" aria-pressed="${task.done}"><svg viewBox="0 0 16 16"><path d="m3 8 3.2 3.2L13 4.5"/></svg></button>
      <div class="task-body" data-action="edit"><p class="task-title">${safe(task.title)}</p>${noteMarkup}<div class="task-meta">${timeMarkup}${dueMarkup}<span class="meta-pill ${categoryClass(task.category)}">${safe(task.category)}</span><span class="priority-pill ${safe(task.priority)}">${task.priority === 'high' ? '↑' : task.priority === 'low' ? '↓' : '·'} ${priorityLabel(task.priority)}</span></div></div>
      <div class="task-actions"><button class="task-icon-button" data-action="delete" aria-label="删除任务" title="删除">×</button></div>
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
      focusTasks = tasks.filter(task => task.date <= todayISO);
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

    const todayNavCount = tasks.filter(t => t.date <= todayISO && !t.done).length;
    const upcomingCount = tasks.filter(t => t.date > todayISO && !t.done).length;
    const pendingCount = tasks.filter(t => !t.done).length;
    const doneCount = tasks.filter(t => t.done).length;
    const weekEnd = addDays(scheduleWeekStart, 6);
    const plannerCount = tasks.filter(t => t.date >= scheduleWeekStart && t.date <= weekEnd).length;
    $('#today-count').textContent = todayNavCount;
    $('#schedule-count').textContent = plannerCount;
    $('#list-count').textContent = pendingCount;
    $('#pending-count').textContent = pendingCount;
    $('#done-count').textContent = doneCount;
    $('#all-chip-count').textContent = visibleTasks().length;
    $('#week-planner').hidden = view !== 'schedule';
    $('#list-status-switch').hidden = view !== 'list';
    $('#add-button-label').textContent = view === 'schedule' ? '新建日程' : '新建任务';
    $('#sort-button').hidden = view === 'schedule';
    renderWeekPlanner();
    $$('.chip').forEach(chip => chip.classList.toggle('active', chip.dataset.filter === activeFilter));
    $$('.status-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.listStatus === listStatus));
    $('#task-list').innerHTML = groupedMarkup(visibleTasks());
    $('#sort-button').querySelector('span').textContent = sortByPriority ? '优先级' : '日期';
    window.ShixuAgent?.refresh();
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
      done: existing?.done || false, createdAt: existing?.createdAt || Date.now(),
      ...(existing?.completedAt ? {completedAt:existing.completedAt} : {})
    };
    if (existing) tasks = tasks.map(t => t.id === existing.id ? task : t);
    else tasks = [task, ...tasks];
    saveTasks();
    const scheduleMode = view === 'schedule';
    closeModal(); render(); showToast(existing ? '修改已保存' : (scheduleMode ? '已加入日程' : '已加入清单'));
  }
  function toggleTask(id) {
    tasks = tasks.map(t => t.id === id ? {...t, done:!t.done, completedAt:!t.done ? Date.now() : null} : t);
    const saved = saveTasks(); render();
    if (!saved) return false;
    const task = tasks.find(t => t.id === id);
    showToast(task?.done ? '完成一件，真不错' : '已移回待办');
    return true;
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
  $$('.chip').forEach(chip => chip.addEventListener('click', () => { activeFilter = chip.dataset.filter; render(); }));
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
  $('#export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({app:'拾序',exportedAt:new Date().toISOString(),tasks}, null, 2)], {type:'application/json'});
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
      const rows = Array.isArray(data) ? data : data?.tasks;
      if (!Array.isArray(rows)) throw new Error('Expected a task array');
      const imported = rows.flatMap(raw => {
        if (!raw || typeof raw !== 'object') return [];
        const title = String(raw.title ?? '').trim();
        const date = String(raw.date ?? '');
        if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(new Date(`${date}T12:00:00`).getTime())) return [];
        const time = String(raw.time ?? '');
        const task = {
          id: String(raw.id || `import-${uid()}`), title: title.slice(0, 120),
          note: String(raw.note ?? '').slice(0, 300), date,
          time: /^\d{2}:\d{2}$/.test(time) ? time : '',
          category: ['工作', '生活', '学习'].includes(raw.category) ? raw.category : '学习',
          priority: ['high', 'medium', 'low'].includes(raw.priority) ? raw.priority : 'medium',
          done: raw.done === true, createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now()
        };
        if (task.done && Number.isFinite(raw.completedAt)) task.completedAt = raw.completedAt;
        return [task];
      });
      if (!imported.length) throw new Error('No valid tasks found');
      const seenIds = new Set(tasks.map(task => String(task.id)));
      const additions = imported.filter(task => {
        if (seenIds.has(task.id)) return false;
        seenIds.add(task.id);
        return true;
      });
      if (!additions.length) { showToast('这些事项已在清单中，没有重复导入'); return; }
      if (!window.confirm(`准备导入 ${additions.length} 项，现有清单不会被替换。是否继续？`)) return;
      saveTasks([...additions, ...tasks]);
      render();
      showToast(`已导入 ${additions.length} 项${imported.length > additions.length ? `，跳过 ${imported.length - additions.length} 项重复内容` : ''}`);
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
        done: false, createdAt: Date.now()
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
        ...(typeof updates.note === 'string' ? {note: updates.note.trim().slice(0, 300)} : {})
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
  render();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
