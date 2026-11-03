/**
 * 拾序 Agent 回归测试（agent.js）——零依赖，node --test 运行。
 *
 * 跑法：node --test tests
 * 约定：
 *  - 用例名以【绿】开头的为回归基线（当前行为正确，断言钉住现状）；
 *  - 以【红】开头的为已确认 bug 的红灯用例，断言写的是“期望行为”，当前必然失败，
 *    修复对应 bug 后应变绿；不许反向修改断言迁就现状。
 *  - 每条用例按四元组断言：识别出的意图（ops 调用序列）/ 命中目标 id / 回复关键片段 / 执行后 store 状态。
 *
 * 时间基准：2026-11-02 是周一（由 fake bridge 的 getToday 注入，对应 agent.js 里
 * dateForRequest / parseTime 的取时间入口）；挂钟时间通过 window.__shixuNow 注入。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const agentSource = fs.readFileSync(path.join(__dirname, '..', 'agent.js'), 'utf8');
const recordsSource = fs.readFileSync(path.join(__dirname, '..', 'records.js'), 'utf8');

const TODAY = '2026-11-02';      // 周一
const TOMORROW = '2026-11-03';
const DAY3 = '2026-11-05';       // 3天后 / 大后天
const FRIDAY = '2026-11-06';     // 本周五
const NEXT_WED = '2026-11-11';   // 下周三

// 捕获未处理的 Promise 拒绝（存储失败用例里 handleSend 的异常会外抛）。
const unhandledRejections = [];
process.on('unhandledRejection', reason => { unhandledRejections.push(reason); });

class FakeQuotaExceededError extends Error {
  constructor(message) { super(message); this.name = 'QuotaExceededError'; }
}

// 预置清单：写作业（今天 19:00 未完成）、整理书桌（今天 已完成）、团队会议（今天）、客户会议（明天）
function defaultTasks() {
  return [
    { id: 't-homework', title: '写作业', date: TODAY, time: '19:00', category: '学习', priority: 'high', done: false },
    { id: 't-desk', title: '整理书桌', date: TODAY, time: '', category: '生活', priority: 'low', done: true },
    { id: 't-meet-a', title: '团队会议', date: TODAY, time: '09:00', category: '工作', priority: 'medium', done: false },
    { id: 't-meet-b', title: '客户会议', date: TOMORROW, time: '14:00', category: '工作', priority: 'medium', done: false }
  ];
}

/** 与 app.js 真实 ShixuAgentBridge 对齐的内存 fake：add/update/delete/toggle 记录调用序列，
 *  可注入第 N 次写入失败。两种失败模式：
 *  - mode:'persist'（默认）——持久化失败：内存保留、方法返回 false 并弹 toast，与修复后 app.js
 *    的 saveTasks（返回布尔）+ bridge（透传失败）一致；
 *  - mode:'throw'——写入直接抛 QuotaExceededError，用于验证 agent 自身健壮性。
 *  update 返回新快照、delete 返回旧快照（与真实 bridge 一致）。 */
function createFakeBridge({ initialTasks = [], today = TODAY, failOnWrite = null } = {}) {
  let seq = 0;
  let tasks = initialTasks.map(task => ({ ...task }));
  const ops = [];
  const toasts = [];
  let writeCount = 0;
  const persistFailures = { count: 0 };
  const maybeFail = () => {
    writeCount += 1;
    if (!failOnWrite || writeCount !== failOnWrite.nth) return false;
    if ((failOnWrite.mode || 'persist') === 'throw') {
      throw new (failOnWrite.ErrorClass || FakeQuotaExceededError)(failOnWrite.message || '模拟存储空间不足');
    }
    persistFailures.count += 1;
    toasts.push('设备存储空间不足，清单暂未保存');
    return true;
  };
  const find = id => tasks.find(task => task.id === id);
  return {
    ops,
    toasts,
    persistFailures,
    all: () => tasks.map(task => ({ ...task })),
    getTasks: () => tasks.map(task => ({ ...task })),
    getToday: () => today,
    addTask(task) {
      ops.push({ op: 'add', task: { ...task } });
      const item = {
        id: `t${String(++seq).padStart(3, '0')}`,
        title: String(task.title || '').trim().slice(0, 120),
        note: String(task.note || '').trim().slice(0, 300),
        date: /^\d{4}-\d{2}-\d{2}$/.test(task.date || '') ? task.date : today,
        time: /^\d{2}:\d{2}$/.test(task.time || '') ? task.time : '',
        category: ['工作', '生活', '学习'].includes(task.category) ? task.category : '生活',
        priority: ['high', 'medium', 'low'].includes(task.priority) ? task.priority : 'medium',
        done: false,
        createdAt: Date.now()
      };
      if (!item.title) return false;
      const failed = maybeFail();
      tasks = [item, ...tasks];
      return failed ? false : item;
    },
    updateTask(id, updates) {
      ops.push({ op: 'update', id, updates: { ...updates } });
      const existing = find(id);
      if (!existing) return false;
      const failed = maybeFail();
      const next = {
        ...existing,
        ...(typeof updates.title === 'string' ? { title: updates.title.trim().slice(0, 120) } : {}),
        ...(typeof updates.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(updates.date) ? { date: updates.date } : {}),
        ...(typeof updates.time === 'string' && (updates.time === '' || /^\d{2}:\d{2}$/.test(updates.time)) ? { time: updates.time } : {}),
        ...(typeof updates.note === 'string' ? { note: updates.note.trim().slice(0, 300) } : {})
      };
      tasks = tasks.map(task => task.id === id ? next : task);
      return failed ? false : { ...next };
    },
    deleteTask(id) {
      ops.push({ op: 'delete', id });
      const existing = find(id);
      if (!existing) return false;
      const failed = maybeFail();
      tasks = tasks.filter(task => task.id !== id);
      return failed ? false : { ...existing };
    },
    toggleTask(id) {
      ops.push({ op: 'toggle', id });
      const existing = find(id);
      if (!existing) return;
      const failed = maybeFail();
      tasks = tasks.map(task => task.id === id
        ? { ...task, done: !task.done, completedAt: !task.done ? Date.now() : null }
        : task);
      if (failed) return false;
    },
    showToast: message => toasts.push(message)
  };
}

function createHarness({ tasks, provider = 'local', memory = '', fetchImpl, failOnWrite, now, localModelImpl, initialRecords, failRecordWrite = false } = {}) {
  const bridge = createFakeBridge({ initialTasks: tasks ?? defaultTasks(), failOnWrite });
  const localModelCalls = [];
  const fetchCalls = [];
  const storage = new Map([
    ['shixu.agent.settings.v1', JSON.stringify({ provider, endpoint: 'https://models.example/v1', model: 'test-model', apiKey: 'test-key' })],
    ...(memory ? [['shixu.agent.memory.v1', memory]] : []),
    ...(initialRecords ? [['shixu.records.v1', JSON.stringify(initialRecords)]] : [])
  ]);
  const elements = new Map();
  class FakeElement {
    constructor(selector) {
      this.selector = selector;
      this.handlers = {};
      this.style = {};
      this.classList = { toggle() {} };
      this.dataset = {};
      this.value = '';
      this.textContent = '';
      this.innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.scrollHeight = 0;
      this.scrollTop = 0;
    }
    addEventListener(type, handler) { this.handlers[type] = handler; }
    insertAdjacentHTML() {}
    focus() {}
    remove() {}
    requestSubmit() { this.handlers.submit?.({ preventDefault() {} }); }
  }
  const getElement = selector => {
    if (!elements.has(selector)) elements.set(selector, new FakeElement(selector));
    return elements.get(selector);
  };
  const document = {
    querySelector: getElement,
    querySelectorAll: () => [],
    addEventListener() {},
    body: { style: {} }
  };
  const window = {
    ShixuAgentBridge: bridge,
    ...(now ? { __shixuNow: now } : {}),
    ShixuLocalModelBridge: {
      status: () => JSON.stringify({ supported: true, downloaded: true, downloading: false, progress: 100 }),
      generate: (system, prompt, requestId) => {
        localModelCalls.push({ system, prompt });
        if (localModelImpl) return localModelImpl(system, prompt, requestId);
        window.__shixuLocalModelResponse(requestId, 'MiniCPM 回复', null);
      }
    }
  };
  const localStorage = {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => {
      // 记录写入失败的模拟：agent 直接写 shixu.records.v1，抛配额错误后应如实回报。
      if (failRecordWrite && key === 'shixu.records.v1') throw new FakeQuotaExceededError('模拟记录存储空间不足');
      storage.set(key, String(value));
    },
    removeItem: key => storage.delete(key)
  };
  const context = {
    window, document, localStorage, Date, Intl, Math, JSON, String, Number, Boolean,
    Map, Set, Promise, Error, RegExp, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      fetchCalls.push({ url, options });
      return fetchImpl ? fetchImpl(url, options, fetchCalls.length) : {
        ok: true, status: 200,
        json: async () => ({ choices: [{ message: { content: '云端模型回复' } }] })
      };
    }
  };
  vm.runInNewContext(recordsSource, context, { filename: 'records.js' });
  vm.runInNewContext(agentSource, context, { filename: 'agent.js' });

  return {
    ops: bridge.ops,
    toasts: bridge.toasts,
    persistFailures: bridge.persistFailures,
    get tasks() { return bridge.all(); },
    records: () => JSON.parse(storage.get('shixu.records.v1') || '[]'),
    fetchCalls,
    localModelCalls,
    storage,
    messages: () => JSON.parse(storage.get('shixu.agent.chat.v1') || '[]'),
    task: id => bridge.all().find(task => task.id === id) || null,
    opsOf(kind) { return bridge.ops.filter(op => op.op === kind); },
    async send(text) {
      getElement('#chat-input').value = text;
      getElement('#chat-form').handlers.submit({ preventDefault() {} });
      await new Promise(resolve => setImmediate(resolve));
      return this.messages().at(-1);
    }
  };
}

// ---------------------------------------------------------------------------
// A. 绿·新增（回归基线）
// ---------------------------------------------------------------------------

test('【绿】记下今天下午3点开会：新增今天 15:00「开会」', async () => {
  const app = createHarness();
  const reply = await app.send('记下今天下午3点开会');
  assert.equal(app.ops.length, 1);                       // 意图：add
  assert.equal(app.ops[0].op, 'add');
  assert.equal(app.ops[0].task.title, '开会');            // 目标
  assert.equal(app.ops[0].task.date, TODAY);
  assert.equal(app.ops[0].task.time, '15:00');
  assert.match(reply.text, /记下了/);                     // 回复
  assert.match(reply.text, /开会/);
  assert.equal(app.tasks.length, 5);                      // store：4 + 1
});

test('【绿】记下明天上午10点看医生：新增明天 10:00，归类生活', async () => {
  const app = createHarness();
  const reply = await app.send('记下明天上午10点看医生');
  assert.equal(app.opsOf('add').length, 1);
  const added = app.tasks.find(task => task.title === '看医生');
  assert.ok(added, '应新增「看医生」');
  assert.equal(added.date, TOMORROW);
  assert.equal(added.time, '10:00');
  assert.equal(added.category, '生活');
  assert.match(reply.text, /记下了/);
});

test('【绿】记下大后天取快递：日期为今天+3', async () => {
  const app = createHarness();
  await app.send('记下大后天取快递');
  const added = app.tasks.find(task => task.title === '取快递');
  assert.ok(added);
  assert.equal(added.date, DAY3);
  assert.equal(app.opsOf('add').length, 1);
});

test('【绿】记下2026年11月5日交报告：解析绝对日期', async () => {
  const app = createHarness();
  await app.send('记下2026年11月5日交报告');
  const added = app.tasks.find(task => task.title === '交报告');
  assert.ok(added);
  assert.equal(added.date, '2026-11-05');
});

test('【绿】记下明天交作业：无时间信息时 time 为空', async () => {
  const app = createHarness();
  await app.send('记下明天交作业');
  const added = app.tasks.find(task => task.title === '交作业');
  assert.ok(added);
  assert.equal(added.date, TOMORROW);
  assert.equal(added.time, '');
});

test('【绿】含“重要”字样的新增标记高优先级', async () => {
  const app = createHarness();
  await app.send('记下明天下午3点参加评审（重要）');
  const added = app.tasks.find(task => /参加评审/.test(task.title));
  assert.ok(added, '应新增包含「参加评审」的任务');
  assert.equal(added.priority, 'high');
  assert.equal(added.date, TOMORROW);
  assert.equal(added.time, '15:00');
});

test('【绿】“记下任务：复习课程”冒号语法可用且归类学习', async () => {
  const app = createHarness();
  await app.send('记下任务：复习课程');
  const added = app.tasks.find(task => task.title === '复习课程');
  assert.ok(added);
  assert.equal(added.category, '学习');
  assert.equal(app.opsOf('add').length, 1);
});

test('【绿】空清单新增第一条成功', async () => {
  const app = createHarness({ tasks: [] });
  const reply = await app.send('记下今天下午3点开会');
  assert.equal(app.opsOf('add').length, 1);
  assert.equal(app.tasks.length, 1);
  assert.match(reply.text, /记下了/);
});

// ---------------------------------------------------------------------------
// A2. Agent 记录路由（陈述/想法 → 记录；有时点/行动 → 任务）
// ---------------------------------------------------------------------------

test('【绿】「记个灵感：复盘成本太高」写入记录，不建任务', async () => {
  const app = createHarness({ now: () => new Date('2026-11-02T18:20:00') });
  const reply = await app.send('记个灵感：复盘成本太高');
  assert.equal(app.ops.length, 0, '不调用任务桥接');
  const list = app.records();
  assert.equal(list.length, 1);
  assert.equal(list[0].content, '灵感：复盘成本太高');
  assert.equal(list[0].source, 'agent', 'Agent 写入的记录标记来源');
  assert.match(reply.text, /已记在记录里，时间 18:20/);
  assert.match(reply.text, /需要变成任务就告诉我/);
  assert.ok(reply.text.includes(list[0].id) || reply.text.includes('复盘成本太高'), '回复含记录 id 或简短原文');
});

test('【绿】「记一下今天想到的事」属于想法，写入记录', async () => {
  const app = createHarness();
  const reply = await app.send('记一下今天想到的事');
  assert.equal(app.ops.length, 0);
  const list = app.records();
  assert.equal(list.length, 1);
  assert.equal(list[0].content, '今天想到的事');
  assert.equal(list[0].source, 'agent');
  assert.match(reply.text, /已记在记录里/);
});

test('【绿】「记下明天下午3点开会」仍建任务（记录路由回归）', async () => {
  const app = createHarness();
  const reply = await app.send('记下明天下午3点开会');
  assert.equal(app.records().length, 0, '有时点不写记录');
  const added = app.opsOf('add');
  assert.equal(added.length, 1);
  assert.equal(added[0].task.title, '开会');
  assert.equal(added[0].task.date, TOMORROW);
  assert.equal(added[0].task.time, '15:00');
  assert.match(reply.text, /已加入清单/);
});

test('【绿】记录写入失败：如实回报“没有保存上”，不谎报已记下', async () => {
  const app = createHarness({ failRecordWrite: true });
  const reply = await app.send('随手记：今天风有点大');
  assert.equal(app.records().length, 0, '存储未写入');
  assert.equal(app.ops.length, 0, '不应退化成建任务');
  assert.match(reply.text, /没有保存上/);
  assert.doesNotMatch(reply.text, /已记在记录里/);
});

test('【绿】now() 注入缝生效：消息时间戳用注入时间，日期基准仍由 bridge.getToday 提供', async () => {
  const app = createHarness({ now: () => new Date(2026, 10, 2, 23, 5) });
  await app.send('你是谁');
  assert.equal(app.messages()[0].time, '23:05');
  const reply = await app.send('记下今天下午3点开会');
  assert.match(reply.text, /记下了/);
  const added = app.tasks.find(task => task.title === '开会');
  assert.equal(added.date, TODAY, 'dateForRequest 的日期基准仍是 bridge.getToday()，与挂钟时间解耦');
});

// ---------------------------------------------------------------------------
// B. 绿·完成 / 恢复 / 删除 / 改期（回归基线）
// ---------------------------------------------------------------------------

test('【绿】完成写作业：toggle 命中 t-homework', async () => {
  const app = createHarness();
  const reply = await app.send('完成写作业');
  assert.equal(app.opsOf('toggle').length, 1);            // 意图：toggle
  assert.deepEqual(app.opsOf('toggle')[0].id, 't-homework'); // 目标
  assert.match(reply.text, /已将「写作业」标记为完成/);      // 回复
  assert.equal(app.task('t-homework').done, true);        // store
});

test('【绿】倒装句“写作业做完了”同样执行完成', async () => {
  const app = createHarness();
  const reply = await app.send('写作业做完了');
  assert.equal(app.opsOf('toggle').length, 1);
  assert.equal(app.opsOf('toggle')[0].id, 't-homework');
  assert.match(reply.text, /已将「写作业」标记为完成/);
  assert.equal(app.task('t-homework').done, true);
});

test('【绿】恢复整理书桌：已完成任务 reopen', async () => {
  const app = createHarness();
  const reply = await app.send('恢复整理书桌');
  assert.equal(app.opsOf('toggle').length, 1);
  assert.equal(app.opsOf('toggle')[0].id, 't-desk');
  assert.match(reply.text, /已将「整理书桌」恢复为待办/);
  assert.equal(app.task('t-desk').done, false);
});

test('【绿】完成已完成的任务：不重复 toggle 并如实提示', async () => {
  const app = createHarness();
  const reply = await app.send('完成整理书桌');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /「整理书桌」已经是已完成状态/);
});

test('【绿】恢复未完成的任务：不重复 toggle 并如实提示', async () => {
  const app = createHarness();
  const reply = await app.send('恢复写作业');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /「写作业」已经是待办状态/);
});

test('【绿】删除整理书桌：命中 t-desk 且从 store 移除', async () => {
  const app = createHarness();
  const reply = await app.send('删除整理书桌');
  assert.equal(app.opsOf('delete').length, 1);
  assert.equal(app.opsOf('delete')[0].id, 't-desk');
  assert.match(reply.text, /已从本机清单删除「整理书桌」/);
  assert.equal(app.task('t-desk'), null);
  assert.equal(app.tasks.length, 3);
});

test('【绿】倒装句“把整理书桌删掉”同样删除', async () => {
  const app = createHarness();
  const reply = await app.send('把整理书桌删掉');
  assert.equal(app.opsOf('delete').length, 1);
  assert.equal(app.opsOf('delete')[0].id, 't-desk');
  assert.match(reply.text, /已从本机清单删除「整理书桌」/);
  assert.equal(app.tasks.length, 3);
});

test('【绿】把写作业改到明天：update 命中 t-homework，时间保留', async () => {
  const app = createHarness();
  const reply = await app.send('把写作业改到明天');
  assert.equal(app.opsOf('update').length, 1);
  assert.equal(app.opsOf('update')[0].id, 't-homework');
  assert.deepEqual(app.opsOf('update')[0].updates, { date: TOMORROW });
  assert.match(reply.text, /已将「写作业」调整到明天 19:00/);
  assert.equal(app.task('t-homework').date, TOMORROW);
  assert.equal(app.task('t-homework').time, '19:00');
});

test('【绿】把写作业改到后天下午2点：日期和时间同时更新', async () => {
  const app = createHarness();
  const reply = await app.send('把写作业改到后天下午2点');
  assert.equal(app.opsOf('update').length, 1);
  assert.equal(app.opsOf('update')[0].id, 't-homework');
  assert.deepEqual(app.opsOf('update')[0].updates, { date: '2026-11-04', time: '14:00' });
  assert.match(reply.text, /调整到11月4日 14:00/);
  assert.equal(app.task('t-homework').date, '2026-11-04');
});

test('【绿】“帮我把写作业改到明天”带客套前缀同样可解析', async () => {
  const app = createHarness();
  const reply = await app.send('帮我把写作业改到明天');
  assert.equal(app.opsOf('update').length, 1);
  assert.equal(app.opsOf('update')[0].id, 't-homework');
  assert.match(reply.text, /调整到明天/);
});

test('【绿】改期到不存在的任务：不执行并如实提示', async () => {
  const app = createHarness();
  const reply = await app.send('把不存在的事改到明天');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /没有在清单里找到「不存在的事」/);
});

test('【绿】“把会议改到明天”多义：不猜着改，列出候选', async () => {
  const app = createHarness();
  const reply = await app.send('把会议改到明天');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /多项相近任务/);
  assert.match(reply.text, /团队会议/);
  assert.match(reply.text, /客户会议/);
});

test('【绿】“删除会议”多义：不执行，请用户说得更完整', async () => {
  const app = createHarness();
  const reply = await app.send('删除会议');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /多项相近任务/);
  assert.match(reply.text, /更完整的名称/);
});

test('【绿】空清单删除任务：如实提示未找到', async () => {
  const app = createHarness({ tasks: [] });
  const reply = await app.send('删除完全不存在的事项');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /没有在清单里找到/);
});

test('【绿】“完成会议”多义：不猜着完成，列出候选', async () => {
  const app = createHarness();
  const reply = await app.send('完成会议');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /多项相近任务/);
});

// ---------------------------------------------------------------------------
// C. 红·相对日期（现状静默落成今天）
// ---------------------------------------------------------------------------

test('【红】记下下周三开会：期望下周三(2026-11-11)，现状落成今天', async () => {
  const app = createHarness();
  const reply = await app.send('记下下周三开会');
  const added = app.tasks.find(task => /开会/.test(task.title));
  // 期望：识别“下周三”相对日期
  assert.ok(added, '期望新增任务；实际是否有新增见失败信息');
  assert.equal(added.date, NEXT_WED, '期望 2026-11-11（下周三）；实际 dateForRequest 不解析“下周三”，落成今天 2026-11-02');
  assert.match(reply.text, /11月11日/, '期望回复给出下周三日期');
});

test('【红】记下周五下午交作业：期望本周五(2026-11-06)，现状落成今天', async () => {
  const app = createHarness();
  await app.send('记下周五下午交作业');
  const added = app.tasks.find(task => /交作业/.test(task.title));
  assert.ok(added, '期望新增任务');
  assert.equal(added.date, FRIDAY, '期望 2026-11-06（周五）；实际不解析星期词，落成今天 2026-11-02');
});

test('【红】记下3天后回访：期望今天+3(2026-11-05)，现状落成今天', async () => {
  const app = createHarness();
  await app.send('记下3天后回访');
  const added = app.tasks.find(task => /回访/.test(task.title));
  assert.ok(added, '期望新增任务');
  assert.equal(added.date, DAY3, '期望 2026-11-05（3天后）；实际不解析“N天后”，落成今天 2026-11-02');
});

// ---------------------------------------------------------------------------
// D. 红/绿·时间解析
// ---------------------------------------------------------------------------

test('【红】记下晚上8点半读书：期望 20:30、标题“读书”，现状 20:00 且标题变“半读书”', async () => {
  const app = createHarness();
  await app.send('记下晚上8点半读书');
  const added = app.tasks.find(task => /读书/.test(task.title));
  assert.ok(added, '期望新增任务');
  assert.equal(added.time, '20:30', '期望 parseTime 支持“8点半”→20:30；实际“半”被丢弃得 20:00');
  assert.equal(added.title, '读书', '期望标题剔除“晚上8点半”；实际残留“半”字');
});

test('【红】记下早上7点半晨跑：期望 07:30，现状 07:00', async () => {
  const app = createHarness();
  await app.send('记下早上7点半晨跑');
  const added = app.tasks.find(task => /晨跑/.test(task.title));
  assert.ok(added, '期望新增任务');
  assert.equal(added.time, '07:30', '期望“7点半”→07:30；实际得 07:00');
});

test('【红】记下明天下午三点开会：中文数字期望 15:00，现状无时间', async () => {
  const app = createHarness();
  await app.send('记下明天下午三点开会');
  const added = app.tasks.find(task => /开会/.test(task.title));
  assert.ok(added, '期望新增任务');
  assert.equal(added.date, TOMORROW);
  assert.equal(added.time, '15:00', '期望“下午三点”→15:00；实际不解析中文数字，time 为空');
});

test('【绿·钉现状】“3点”无时段标记默认按凌晨段解析为 03:00', async () => {
  const app = createHarness();
  await app.send('记下明天3点开会');
  const added = app.tasks.find(task => /开会/.test(task.title));
  assert.ok(added, '应新增任务（现状标题会残留“3点”前缀，一并钉住）');
  assert.equal(added.date, TOMORROW);
  assert.equal(added.time, '03:00', '无时段标记时的现状行为：直接按 24 小时制小时解析');
  assert.equal(added.title, '3点开会', '钉现状：无时段词时“3点”不会被从标题剔除');
});

// ---------------------------------------------------------------------------
// E. 红·动词冲突（“取消”歧义）
// ---------------------------------------------------------------------------

test('【红】取消完成写作业：期望走 reopen 真正 toggle，现状误删任务', async () => {
  // 夹具修正：仅本用例预置「写作业」为已完成，reopen 才有 toggle 对象；断言保持原样。
  // （不能翻全局预置：会破坏「完成写作业」「恢复写作业」「帮我规划今天」等绿灯。）
  const app = createHarness({ tasks: defaultTasks().map(task => task.id === 't-homework' ? {...task, done: true} : task) });
  const reply = await app.send('取消完成写作业');
  // 期望：意图为 reopen（toggle），任务仍在且变回未完成
  assert.deepEqual(app.opsOf('delete'), [], '期望不删除任何任务；实际 tryDelete 先命中“取消”把任务删了');
  assert.equal(app.opsOf('toggle').length, 1, '期望执行一次 toggle（恢复未完成）');
  assert.equal(app.opsOf('toggle')[0]?.id, 't-homework');
  assert.match(reply.text, /恢复|待办/, '期望回复表明已恢复为待办');
  assert.ok(app.task('t-homework'), '期望任务仍存在');
  assert.equal(app.task('t-homework')?.done, false, '期望任务回到未完成状态');
});

test('【红】取消不存在的任务：期望提示“取消”的歧义（取消完成还是取消任务），现状只说没找到', async () => {
  const app = createHarness();
  const reply = await app.send('取消读书会');
  assert.deepEqual(app.ops, [], '期望不执行任何写操作');
  assert.match(reply.text, /取消完成|是想取消|请确认|哪一个/,
    '期望针对“取消”给出歧义提示；实际按删除处理并回复“没有在清单里找到”');
});

// ---------------------------------------------------------------------------
// F. 红·多义追问 + 序号选择
// ---------------------------------------------------------------------------

test('【红】删除会议→追问后回“1”：期望只删除第一项「团队会议」，现状无任何执行', async () => {
  const app = createHarness();
  const ask = await app.send('删除会议');
  assert.match(ask.text, /多项相近任务/, '第一步应列出候选');
  const reply = await app.send('1');
  assert.equal(app.opsOf('delete').length, 1, '期望回“1”后删除第一项；实际序号选择未实现，无任何删除');
  assert.equal(app.opsOf('delete')[0]?.id, 't-meet-a', '期望命中的是列表第一项「团队会议」');
  assert.match(reply.text, /团队会议/, '期望回复确认删除了「团队会议」');
  assert.equal(app.task('t-meet-a'), null);
  assert.ok(app.task('t-meet-b'), '期望「客户会议」不受影响');
});

test('【红】删除会议→追问后回“第一个”：期望同“1”，只执行第一项', async () => {
  const app = createHarness();
  await app.send('删除会议');
  const reply = await app.send('第一个');
  assert.equal(app.opsOf('delete').length, 1, '期望回“第一个”后删除第一项；实际无任何删除');
  assert.equal(app.opsOf('delete')[0]?.id, 't-meet-a');
  assert.match(reply.text, /团队会议/);
  assert.ok(app.task('t-meet-b'), '「客户会议」应保留');
});

// ---------------------------------------------------------------------------
// G. 红·批量指代
// ---------------------------------------------------------------------------

test('【绿】“把这几个都删了”：两段式确认——先列清单不删除，确认后才批量删除', async () => {
  const app = createHarness();
  const ask = await app.send('把这几个都删了');
  // 第一轮：只列清单与总数，不执行任何删除，store 不变
  assert.equal(app.opsOf('delete').length, 0, '第一轮不应执行删除');
  assert.equal(app.tasks.length, 4, '第一轮不改变清单');
  assert.match(ask.text, /共 \d+ 项/, '第一轮给出总数');
  assert.match(ask.text, /确认删除/, '第一轮提示回复“确认删除”执行');
  assert.match(ask.text, /写作业/, '列出命中项：今天的未完成任务');
  assert.match(ask.text, /团队会议/, '列出命中项：今天的未完成任务');
  assert.doesNotMatch(ask.text, /客户会议/, '明天的任务不在“今天（含逾期）”范围内');
  assert.doesNotMatch(ask.text, /理清安排/, '不应落入通用兜底文案');
  // 第二轮：确认后逐条删除今天未完成的 2 项，回显结果
  const reply = await app.send('确认删除');
  assert.equal(app.opsOf('delete').length, 2, '确认后删除今天未完成的 2 项');
  assert.deepEqual(app.opsOf('delete').map(op => op.id).sort(), ['t-homework', 't-meet-a']);
  assert.match(reply.text, /已删除/, '确认后回显删除结果');
  assert.equal(app.task('t-homework'), null, '写作业应被删除');
  assert.equal(app.task('t-meet-a'), null, '团队会议应被删除');
  assert.ok(app.task('t-desk'), '已完成任务不在批量范围');
  assert.ok(app.task('t-meet-b'), '明天的任务不在批量范围');
});

test('【绿】批量删除待确认时回复“取消”：不执行删除，清单不变', async () => {
  const app = createHarness();
  await app.send('把这几个都删了');
  const reply = await app.send('取消');
  assert.equal(app.opsOf('delete').length, 0, '取消后不删除');
  assert.equal(app.tasks.length, 4, '清单数量不变');
  assert.match(reply.text, /已取消/, '回显已取消');
});

test('【绿】无待确认上下文时“确认删除”：不误删，提示重新说明', async () => {
  const app = createHarness();
  const reply = await app.send('确认删除');
  assert.equal(app.opsOf('delete').length, 0, '没有 pending 时不得删除');
  assert.equal(app.tasks.length, 4, '清单数量不变');
  assert.match(reply.text, /没有待确认的删除/, '提示没有待确认的删除');
});

test('【绿】批量删除确认超过 5 分钟过期：确认失效，不误删', async () => {
  let clock = new Date('2026-11-02T10:00:00').getTime();
  const app = createHarness({ now: () => new Date(clock) });
  await app.send('把这几个都删了');
  clock += 6 * 60 * 1000; // 越过 5 分钟有效期
  const reply = await app.send('确认删除');
  assert.equal(app.opsOf('delete').length, 0, '过期后确认无效');
  assert.equal(app.tasks.length, 4, '清单数量不变');
  assert.match(reply.text, /没有待确认的删除/, '按无待确认上下文处理');
});

test('【绿】“全部完成”：两段式确认——默认只处理今天（含逾期），确认后才逐条 toggle', async () => {
  const app = createHarness();
  const ask = await app.send('全部完成');
  // 第一轮：只列清单与总数，不执行 toggle
  assert.equal(app.opsOf('toggle').length, 0, '第一轮不应执行 toggle');
  assert.match(ask.text, /共 \d+ 项/, '第一轮给出总数');
  assert.match(ask.text, /确认完成/, '提示回复“确认完成”执行');
  assert.match(ask.text, /写作业/, '列出今天未完成项');
  assert.match(ask.text, /团队会议/, '列出今天未完成项');
  assert.doesNotMatch(ask.text, /客户会议/, '明天的任务不在“今天（含逾期）”范围');
  assert.doesNotMatch(ask.text, /没有在清单里找到「全部」/, '不应把“全部”当任务名去查找');
  // 第二轮：确认后只完成今天（含逾期）的未完成项
  const reply = await app.send('确认完成');
  const toggles = app.opsOf('toggle');
  assert.equal(toggles.length, 2, '确认后只完成今天的两项未完成任务');
  assert.deepEqual(toggles.map(op => op.id).sort(), ['t-homework', 't-meet-a']);
  assert.ok(app.task('t-homework').done && app.task('t-meet-a').done, '今天的两项应已完成');
  assert.equal(app.task('t-meet-b').done, false, '明天的任务保持未完成');
  assert.match(reply.text, /完成/, '回复确认完成情况');
  assert.match(reply.text, /写作业/, '逐条回显标题');
});

test('【绿】“本周全部完成”：明确说本周才扩到本周范围', async () => {
  const app = createHarness();
  const ask = await app.send('本周全部完成');
  assert.equal(app.opsOf('toggle').length, 0, '第一轮不应执行 toggle');
  assert.match(ask.text, /共 3 项/, '本周范围含明天任务，共 3 项');
  assert.match(ask.text, /本周/, '话术标明范围是本周');
  await app.send('确认完成');
  assert.deepEqual(app.opsOf('toggle').map(op => op.id).sort(), ['t-homework', 't-meet-a', 't-meet-b']);
  assert.ok(app.tasks.every(task => task.done), '本周未完成任务全部完成');
});

// ---------------------------------------------------------------------------
// H. 空清单 / 存储写入失败
// ---------------------------------------------------------------------------

test('【绿】空清单查询今天任务：如实提示没有记录', async () => {
  const app = createHarness({ tasks: [] });
  const reply = await app.send('今天有什么任务');
  assert.equal(app.ops.length, 0);
  assert.match(reply.text, /没有记录在清单里的任务或日程/);
});

test('【红】存储写入失败时新增：期望回复“未保存”而不是谎报记下了', async () => {
  // 注入第 1 次写入失败。mode:'persist' 与真实 app.js 行为一致：
  // QuotaExceededError 被 app.js 的 saveTasks 吞掉、只弹 toast，bridge 仍返回成功——
  // 这正是 agent 会“谎报记下了”的根因。（mode:'throw' 可用于未来验证 agent 对异常的健壮性。）
  const app = createHarness({ failOnWrite: { nth: 1, mode: 'persist' } });
  const reply = await app.send('记下今天下午3点开会');
  assert.match(reply.text, /未保存|没有保存|保存失败/, '期望明确告知未保存；实际回复仍称已加入清单');
  assert.doesNotMatch(reply.text, /记下了/, '不得谎报已保存');
  assert.equal(app.persistFailures.count, 1, 'fake bridge 记录到一次持久化失败');
});

// ---------------------------------------------------------------------------
// I. 超长对话压缩 / 模型历史
// ---------------------------------------------------------------------------

test('【绿】超长对话触发压缩后：聊天记忆裁剪到 50 条但不为 0，用户记忆不受影响', async () => {
  const app = createHarness({ memory: '我希望上午处理需要专注的工作' });
  for (let i = 0; i < 55; i++) await app.send(`闲聊 ${i}`);
  const stored = app.messages();
  assert.equal(stored.length, 50, 'saveMessages 裁剪到最近 50 条');
  assert.ok(stored.length > 0, '压缩后聊天记忆不能被削到 0');
  assert.equal(stored[0].text, '闲聊 30', '保留的是最近的消息，最早的被裁掉');
  assert.equal(stored.at(-2).text, '闲聊 54', '最新一轮用户消息完整保留');
  assert.equal(stored.at(-1).role, 'assistant', '最新一轮的助手回复在最后');
  assert.equal(app.storage.get('shixu.agent.memory.v1'), '我希望上午处理需要专注的工作', '用户主动保存的记忆不被聊天压缩波及');
});

test('【红】模型错误消息不得进入送给模型的历史，现状原样回传', async () => {
  let call = 0;
  const app = createHarness({
    provider: 'custom',
    fetchImpl: async () => {
      call += 1;
      if (call === 1) return { ok: false, status: 500, json: async () => ({ error: { message: 'boom' } }) };
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '第二次回复' } }] }) };
    }
  });
  const first = await app.send('随便聊聊天气');
  assert.match(first.text, /连接模型失败/, '第一轮应如实告知模型调用失败');
  const second = await app.send('再聊聊');
  assert.equal(second.text, '第二次回复');
  const payload = JSON.parse(app.fetchCalls[1].options.body);
  const polluted = payload.messages.filter(message => /连接模型失败/.test(message.content));
  assert.deepEqual(polluted, [], '期望历史中不含上一轮的报错文案；实际错误消息被当作 assistant 历史发回给模型');
});

test('【绿】minicpm 压缩路径：超长输入下清单与记忆摘要仍在系统提示里', async () => {
  const app = createHarness({
    provider: 'minicpm',
    memory: '我希望上午处理需要专注的工作'
  });
  const longText = '请帮我梳理一下最近的工作思路，包括优先级、时间分配和可能的调整方向，'.repeat(10);
  await app.send(longText);
  assert.equal(app.localModelCalls.length, 1);
  assert.match(app.localModelCalls[0].system, /清单：/, '压缩后仍保留清单摘要');
  assert.match(app.localModelCalls[0].system, /记忆：.*上午/, '压缩后记忆摘要仍在，未被削到 0');
  assert.match(app.localModelCalls[0].prompt, /用户：/, '用户消息保留');
});

// ---------------------------------------------------------------------------
// J. 绿·查询 / 路由 / 降级（回归基线）
// ---------------------------------------------------------------------------

test('【绿】自我介绍', async () => {
  const app = createHarness();
  const reply = await app.send('你是谁');
  assert.match(reply.text, /我是拾序 Agent/);
  assert.match(reply.text, /新增、完成或恢复、改期和删除/);
  assert.equal(app.ops.length, 0);
});

test('【绿】今天有什么任务：汇总今天 3 项', async () => {
  const app = createHarness();
  const reply = await app.send('今天有什么任务');
  assert.match(reply.text, /今天有 3 项安排/);
  assert.match(reply.text, /团队会议/);
  assert.match(reply.text, /写作业/);
  assert.equal(app.ops.length, 0);
});

test('【绿】明天有什么安排：汇总明天 1 项', async () => {
  const app = createHarness();
  const reply = await app.send('明天有什么安排');
  assert.match(reply.text, /明天有 1 项安排/);
  assert.match(reply.text, /客户会议/);
});

test('【绿】本周任务：汇总 11月2日—11月8日 共 4 项', async () => {
  const app = createHarness();
  const reply = await app.send('本周任务');
  assert.match(reply.text, /有 4 项安排/);
  assert.match(reply.text, /11月8日/);
});

test('【绿】下周有什么安排：范围是下周且提示暂无记录', async () => {
  const app = createHarness();
  const reply = await app.send('下周有什么安排');
  assert.match(reply.text, /11月9日—11月15日/);
  assert.match(reply.text, /暂时没有记录的安排/);
});

test('【绿】完成情况：给出全部清单统计与逾期数', async () => {
  const app = createHarness();
  const reply = await app.send('完成情况');
  assert.match(reply.text, /全部清单：/);
  assert.match(reply.text, /0 项逾期未完成/);
});

test('【绿】帮我规划今天：给出未完成任务的建议顺序', async () => {
  const app = createHarness();
  const reply = await app.send('帮我规划今天');
  assert.match(reply.text, /今天待完成 2 项/);
  assert.match(reply.text, /写作业/);
  assert.equal(app.ops.length, 0);
});

test('【绿】怎么用：给出能力说明', async () => {
  const app = createHarness();
  const reply = await app.send('怎么用');
  assert.match(reply.text, /新增任务/);
  assert.match(reply.text, /删除任务/);
});

test('【绿】离线模式开放对话落到本地兜底文案，不调用模型', async () => {
  const app = createHarness();
  const reply = await app.send('随便聊聊天气');
  assert.match(reply.text, /理清安排/);
  assert.equal(app.localModelCalls.length, 0);
  assert.equal(app.fetchCalls.length, 0);
  assert.equal(app.ops.length, 0);
});

test('【绿】minicpm 开放对话交给本机模型', async () => {
  const app = createHarness({ provider: 'minicpm' });
  const reply = await app.send('随便聊聊天气');
  assert.equal(reply.text, 'MiniCPM 回复');
  assert.equal(app.localModelCalls.length, 1);
  assert.match(app.localModelCalls[0].prompt, /随便聊聊天气/);
  assert.equal(app.ops.length, 0);
});

test('【绿】custom 开放对话走云端接口且系统提示带任务上下文', async () => {
  const app = createHarness({ provider: 'custom' });
  const reply = await app.send('随便聊聊天气');
  assert.equal(reply.text, '云端模型回复');
  assert.equal(app.fetchCalls.length, 1);
  assert.equal(app.fetchCalls[0].url, 'https://models.example/v1/chat/completions');
  const payload = JSON.parse(app.fetchCalls[0].options.body);
  assert.equal(payload.messages[0].role, 'system');
  assert.match(payload.messages[0].content, /当前日期：2026-11-02/);
  assert.match(payload.messages.at(-1).content, /随便聊聊天气/);
});

test('【绿】minicpm 推理失败：如实降级提示，不谎报成功', async () => {
  const app = createHarness({
    provider: 'minicpm',
    // generate 同步抛错 → requestLocalModelViaAndroid 的 try/catch 将 promise 置为 rejected
    localModelImpl: () => { throw new Error('本机推理超时'); }
  });
  const reply = await app.send('随便聊聊天气');
  assert.match(reply.text, /本机模型暂不可用/);
  assert.match(reply.text, /本机推理超时/);
  assert.doesNotMatch(reply.text, /MiniCPM 回复/, '不得把失败伪装成正常回复');
  assert.equal(app.messages().at(-1).role, 'assistant', '失败回复也要持久化到聊天记录');
});

test('【绿】无上下文发“1”：不误执行任何任务操作', async () => {
  const app = createHarness();
  const reply = await app.send('1');
  assert.equal(app.ops.length, 0, '裸序号不应触发删除/完成');
  assert.match(reply.text, /理清安排/, '落回兜底引导文案');
});
