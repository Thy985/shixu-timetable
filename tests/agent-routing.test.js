const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const agentSource = fs.readFileSync(path.join(__dirname, '..', 'agent.js'), 'utf8');

function createHarness({ provider = 'minicpm', tasks, fetchImpl } = {}) {
  const today = '2026-11-02';
  const taskList = tasks || [{ id: 'task-1', title: '整理书桌', date: today, time: '18:00', done: false, category: '生活', priority: 'medium' }];
  const localModelCalls = [];
  const cloudCalls = [];
  const operations = { add: [], delete: [], toggle: [], update: [] };
  const storage = new Map([
    ['shixu.agent.settings.v1', JSON.stringify({ provider, endpoint: 'https://models.example/v1', model: 'test-model', apiKey: 'test-key' })]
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
    ShixuAgentBridge: {
      getToday: () => today,
      getTasks: () => taskList,
      addTask: task => {
        operations.add.push(task);
        const created = { ...task, id: `task-${taskList.length + 1}`, done: false };
        taskList.push(created);
        return created;
      },
      deleteTask: id => {
        operations.delete.push(id);
        const index = taskList.findIndex(task => task.id === id);
        return index < 0 ? null : taskList.splice(index, 1)[0];
      },
      toggleTask: id => {
        operations.toggle.push(id);
        const task = taskList.find(item => item.id === id);
        if (task) task.done = !task.done;
        return task;
      },
      updateTask: (id, update) => {
        operations.update.push({ id, update });
        const task = taskList.find(item => item.id === id);
        if (task) Object.assign(task, update);
        return task;
      },
      showToast() {}
    },
    ShixuLocalModelBridge: {
      status: () => JSON.stringify({ supported: true, downloaded: true, downloading: false, progress: 100 }),
      generate: (system, prompt, requestId) => {
        localModelCalls.push({ system, prompt });
        window.__shixuLocalModelResponse(requestId, 'MiniCPM 回复', null);
      }
    }
  };
  const localStorage = {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key)
  };
  const context = {
    window, document, localStorage, Date, Intl, Math, JSON, String, Number, Boolean,
    Map, Set, Promise, Error, RegExp, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options) => {
      cloudCalls.push({ url, options });
      return fetchImpl ? fetchImpl(url, options) : {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '云端模型回复' } }] })
      };
    }
  };
  vm.runInNewContext(agentSource, context, { filename: 'agent.js' });

  return {
    localModelCalls,
    cloudCalls,
    operations,
    taskList,
    async send(text) {
      getElement('#chat-input').value = text;
      getElement('#chat-form').handlers.submit({ preventDefault() {} });
      await new Promise(resolve => setImmediate(resolve));
      const messages = JSON.parse(storage.get('shixu.agent.chat.v1') || '[]');
      return messages.at(-1)?.text;
    }
  };
}

test('截图中的任务问题和 Agent 自我介绍直接由本机规则回答', async () => {
  const app = createHarness();
  const who = await app.send('你是谁');
  assert.match(who, /^我是拾序 Agent/);
  const skills = await app.send('你会什么');
  assert.match(skills, /查看今天、明天和本周的任务/);
  const today = await app.send('今天有什么任务');
  assert.match(today, /今天有 1 项安排/);
  assert.match(today, /整理书桌/);
  const moreToday = await app.send('今天还有哪些任务？');
  assert.equal(moreToday, today);
  assert.equal(app.localModelCalls.length, 0);
  assert.equal(app.operations.add.length, 0);
});

test('开放式聊天仍交给本机 MiniCPM', async () => {
  const app = createHarness();
  const reply = await app.send('用一句话解释为什么整理任务会让人更专注');
  assert.equal(reply, 'MiniCPM 回复');
  assert.equal(app.localModelCalls.length, 1);
  assert.match(app.localModelCalls[0].prompt, /整理任务会让人更专注/);
  assert.doesNotMatch(app.localModelCalls[0].system, /本机处理摘要/);
});

test('任务新增仍使用本机工具且不调用模型', async () => {
  const app = createHarness();
  const reply = await app.send('记下明天下午3点开会');
  assert.match(reply, /已加入清单/);
  assert.equal(app.operations.add.length, 1);
  assert.equal(app.localModelCalls.length, 0);
});

test('自定义云端模型路径仍处理非任务操作对话', async () => {
  const app = createHarness({ provider: 'custom' });
  const reply = await app.send('请给我一个整理工作的简单建议');
  assert.equal(reply, '云端模型回复');
  assert.equal(app.cloudCalls.length, 1);
  assert.equal(app.cloudCalls[0].url, 'https://models.example/v1/chat/completions');
  assert.equal(app.localModelCalls.length, 0);
});
