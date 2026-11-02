(() => {
  'use strict';
  const CHAT_KEY = 'shixu.agent.chat.v1';
  const SETTINGS_KEY = 'shixu.agent.settings.v1';
  const MEMORY_KEY = 'shixu.agent.memory.v1';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const safe = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const pad = n => String(n).padStart(2, '0');
  const toISO = date => `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
  const today = () => window.ShixuAgentBridge.getToday();
  const addDays = (iso, amount) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate()+amount); return toISO(d); };
  const monday = iso => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate()-((d.getDay()+6)%7)); return toISO(d); };
  const formatDate = iso => { if (iso === today()) return '今天'; if (iso === addDays(today(),1)) return '明天'; if (iso === addDays(today(),-1)) return '昨天'; const d = new Date(`${iso}T12:00:00`); return `${d.getMonth()+1}月${d.getDate()}日`; };
  const readJSON = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch (_) { return fallback; } };
  let settings = readJSON(SETTINGS_KEY, {provider:'local', endpoint:'', model:'', apiKey:''});
  let memory = localStorage.getItem(MEMORY_KEY) || '';
  let messages = readJSON(CHAT_KEY, []);
  if (!Array.isArray(messages)) messages = [];
  let busy = false;
  const pendingNativeRequests = new Map();
  const pendingLocalRequests = new Map();
  let localModelStatus = {supported:false,downloaded:false,downloading:false,progress:0,sizeBytes:792619648};
  try { if (window.ShixuLocalModelBridge?.status) localModelStatus=JSON.parse(window.ShixuLocalModelBridge.status()); } catch (_) {}
  window.__shixuModelResponse = (requestId, status, body) => {
    const pending = pendingNativeRequests.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer); pendingNativeRequests.delete(requestId);
    let data;
    try { data = JSON.parse(body || '{}'); } catch (_) { data = {error:{message:String(body || '模型请求失败')}}; }
    pending.resolve({ok:status>=200 && status<300, status, json:async()=>data});
  };
  window.__shixuLocalModelResponse = (requestId, text, error) => {
    const pending=pendingLocalRequests.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer); pendingLocalRequests.delete(requestId);
    if (error) pending.reject(new Error(error));
    else pending.resolve(String(text||''));
  };
  window.__shixuLocalModelEvent = (event, data={}) => {
    localModelStatus={...localModelStatus,...data};
    if (event==='download-complete') { localModelStatus.downloaded=true; localModelStatus.downloading=false; localModelStatus.progress=100; }
    if (event==='download-failed'||event==='download-cancelled'||event==='model-deleted'||event==='delete-failed') localModelStatus.downloading=false;
    if (event==='model-deleted') { localModelStatus.downloaded=false; localModelStatus.progress=0; }
    updateLocalModelPanel();
    if (data.message && ['download-complete','download-failed','download-cancelled','model-deleted','delete-failed'].includes(event)) window.ShixuAgentBridge.showToast(data.message);
  };

  function requestModelViaAndroid(url, payload) {
    return new Promise((resolve,reject)=>{
      const requestId=`m${Date.now()}${Math.random().toString(16).slice(2)}`;
      const timer=setTimeout(()=>{pendingNativeRequests.delete(requestId);reject(new Error('模型请求超时'));},27000);
      pendingNativeRequests.set(requestId,{resolve,reject,timer});
      try { window.ShixuModelBridge.request(url,`Bearer ${settings.apiKey}`,JSON.stringify(payload),requestId); }
      catch(error) { clearTimeout(timer);pendingNativeRequests.delete(requestId);reject(error); }
    });
  }
  function requestLocalModelViaAndroid(systemPrompt, prompt) {
    return new Promise((resolve,reject)=>{
      if (!window.ShixuLocalModelBridge?.generate) { reject(new Error('本机模型仅支持拾序 Android App。')); return; }
      const requestId=`l${Date.now()}${Math.random().toString(16).slice(2)}`;
      const timer=setTimeout(()=>{pendingLocalRequests.delete(requestId);reject(new Error('本机推理时间较长，请稍后重试。'));},300000);
      pendingLocalRequests.set(requestId,{resolve,reject,timer});
      try { window.ShixuLocalModelBridge.generate(systemPrompt,prompt,requestId); }
      catch(error) { clearTimeout(timer);pendingLocalRequests.delete(requestId);reject(error); }
    });
  }
  function refreshLocalModelStatus() {
    try { if (window.ShixuLocalModelBridge?.status) localModelStatus=JSON.parse(window.ShixuLocalModelBridge.status()); }
    catch (_) {}
    updateLocalModelPanel();
  }
  function updateLocalModelPanel() {
    const status=$('#local-model-status');
    if (!status) return;
    const state=localModelStatus;
    if (!state.supported) status.textContent=window.ShixuLocalModelBridge?'此设备的 Android 系统版本或架构暂不支持本机推理。':'本机模型仅支持拾序 Android App。';
    else if (state.downloading) status.textContent=`正在下载 MiniCPM5-1B：${Math.max(0,Math.min(100,Number(state.progress)||0))}%`;
    else if (state.downloaded) status.textContent='已下载并校验，模型文件仅保存在本机。';
    else status.textContent='尚未下载。点击下方按钮后才会开始下载，完成后可离线使用。';
    const progress=$('#local-model-progress');
    if (progress) { progress.value=Math.max(0,Math.min(100,Number(state.progress)||0)); progress.hidden=!state.downloading; }
    const download=$('#download-local-model');
    if (download) { download.disabled=!state.supported||state.downloading||state.downloaded; download.textContent=state.downloading?'正在下载…':state.downloaded?'模型已就绪':'下载模型（约 756 MiB）'; }
    const cancel=$('#cancel-local-model');
    if (cancel) cancel.hidden=!state.downloading;
    const remove=$('#delete-local-model');
    if (remove) remove.hidden=!state.downloaded||state.downloading;
  }

  function saveMessages() {
    messages = messages.slice(-50);
    try { localStorage.setItem(CHAT_KEY, JSON.stringify(messages)); } catch (_) {}
  }
  function escapeAndKeepLines(text) { return safe(text).replace(/\n/g, '<br>'); }
  function renderMessages() {
    const box = $('#chat-messages');
    if (!messages.length) {
      box.innerHTML = '<div class="chat-welcome"><div class="welcome-mark">✳</div><strong>嗨，我是拾序 Agent</strong><p>我可以查看安排，也能直接操作本机清单：新增、完成/恢复、改期或删除任务。<br>例如“记下明天下午3点开会”“完成整理书桌”或“删除整理书桌”。</p></div>';
      return;
    }
    box.innerHTML = messages.map(item => `<div class="chat-message ${item.role === 'user' ? 'user' : 'assistant'}"><div class="chat-bubble">${escapeAndKeepLines(item.text)}</div><span class="chat-time">${safe(item.time || '')}</span></div>`).join('');
    box.scrollTop = box.scrollHeight;
  }
  function nowTime() { return new Intl.DateTimeFormat('zh-CN', {hour:'2-digit',minute:'2-digit'}).format(new Date()); }
  function appendMessage(role, text) {
    messages.push({role, text, time:nowTime()}); saveMessages(); renderMessages();
  }
  function showTyping(show) {
    const existing = $('.chat-message.loading');
    if (!show) { existing?.remove(); return; }
    if (existing) return;
    $('#chat-messages').insertAdjacentHTML('beforeend', '<div class="chat-message assistant loading"><div class="chat-bubble">正在整理<span class="typing-dots"><i></i><i></i><i></i></span></div></div>');
    $('#chat-messages').scrollTop = $('#chat-messages').scrollHeight;
  }
  function dateForRequest(text) {
    const base = today();
    if (/大后天/.test(text)) return addDays(base,3);
    if (/后天/.test(text)) return addDays(base,2);
    if (/明天|明日/.test(text)) return addDays(base,1);
    if (/昨天|昨日/.test(text)) return addDays(base,-1);
    const found = text.match(/(20\d{2})[年/.\-](\d{1,2})[月/.\-](\d{1,2})日?/);
    if (found) return `${found[1]}-${pad(Number(found[2]))}-${pad(Number(found[3]))}`;
    return base;
  }
  function completionLine(list) {
    const completed = list.filter(task => task.done).length;
    const pending = list.length - completed;
    const percent = list.length ? Math.round(completed/list.length*100) : 0;
    return `共 ${list.length} 项，已完成 ${completed} 项、待完成 ${pending} 项，完成率 ${percent}%。`;
  }
  function timeDescription(task) { return task.time ? ` ${task.time}` : ''; }
  function summarizeDay(day, tasks) {
    const items = tasks.filter(task => task.date === day).sort((a,b) => (a.time||'99:99').localeCompare(b.time||'99:99'));
    if (!items.length) return `${formatDate(day)}目前没有记录在清单里的任务或日程。`;
    const rows = items.map((task, i) => `${i+1}. ${task.done ? '✓' : '○'}${timeDescription(task)} ${task.title}${task.done ? '（已完成）' : ''}`).join('\n');
    return `${formatDate(day)}有 ${items.length} 项安排：\n${rows}\n${completionLine(items)}`;
  }
  function summarizeWeek(tasks, start) {
    const end = addDays(start,6);
    const items = tasks.filter(task => task.date >= start && task.date <= end).sort((a,b) => a.date.localeCompare(b.date) || (a.time||'99:99').localeCompare(b.time||'99:99'));
    if (!items.length) return `本周（${formatDate(start)}—${formatDate(end)}）暂时没有记录的安排。`;
    const byDay = [...new Set(items.map(task => task.date))];
    const rows = byDay.map(day => `${formatDate(day)}：${items.filter(task => task.date===day).map(task => `${task.time ? task.time+' ' : ''}${task.title}${task.done ? ' ✓' : ''}`).join('、')}`).join('\n');
    return `本周（${formatDate(start)}—${formatDate(end)}）有 ${items.length} 项安排，${completionLine(items)}\n${rows}`;
  }
  function planForToday(tasks) {
    const items = tasks.filter(task => task.date===today() && !task.done).sort((a,b) => {
      const rank={high:0,medium:1,low:2}; return (rank[a.priority]??1)-(rank[b.priority]??1) || (a.time||'99:99').localeCompare(b.time||'99:99');
    });
    if (!items.length) return '今天没有未完成的任务记录。可以先留出休息和机动时间；如果有新安排，告诉我“记下……”即可。';
    const conflicts=[];
    const timed=items.filter(t=>t.time);
    for(let i=1;i<timed.length;i++) if(timed[i].time===timed[i-1].time) conflicts.push(timed[i].time);
    let answer=`今天待完成 ${items.length} 项。我建议先处理重要事项，再穿插短休息：\n${items.map((t,i)=>`${i+1}. ${t.time ? t.time+' · ' : ''}${t.title}${t.priority==='high'?'（重要）':''}`).join('\n')}`;
    if (conflicts.length) answer += `\n提示：${[...new Set(conflicts)].join('、')}有多项同一时间的安排，可以检查一下是否冲突。`;
    else answer += '\n若时间安排有变，我可以帮你更新任务日期或备注；目前我不会擅自改动现有安排。';
    return answer;
  }
  function cleanTaskTarget(value) {
    return String(value || '').trim()
      .replace(/^[\s：:，,、\-「“"'【（(]+|[\s。！!？?，,、\-」”"'】）)]+$/g, '')
      .replace(/^(?:任务|待办|日程)\s*/, '')
      .replace(/\s*(?:这个|这条)?(?:任务|待办|日程)$/, '')
      .replace(/^(?:一下|一项|一条)\s*/, '')
      .trim();
  }
  function matchingTasks(name, tasks) {
    if (!name || name.length < 2) return [];
    const query = name.toLocaleLowerCase();
    const exact = tasks.filter(task => task.title.trim().toLocaleLowerCase() === query);
    if (exact.length) return exact;
    return tasks.filter(task => task.title.toLocaleLowerCase().includes(query) || query.includes(task.title.toLocaleLowerCase()));
  }
  function taskActionTarget(text, kind) {
    const value = text.trim().replace(/[。！!？?]+$/, '');
    const lead = '(?:请|麻烦)?(?:帮我)?(?:把)?\\s*';
    const quote = '[「“"\\\']?';
    const close = '[」”"\\\']?';
    let patterns;
    if (kind === 'delete') {
      const verbs = '(?:删除|删掉|删去|移除|去掉|取消)(?:掉)?';
      patterns = [
        new RegExp(`^${lead}${quote}(.+?)${close}\\s*(?:(?:这个|这条)?(?:任务|待办|日程))?\\s*(?:从清单(?:中)?|从待办(?:中)?)?\\s*${verbs}$`),
        new RegExp(`^${lead}${verbs}\\s*(?:(?:清单(?:里的)?|待办(?:里的)?|任务|日程)\\s*(?:中的?)?)?${quote}(.+?)${close}$`)
      ];
    } else if (kind === 'complete') {
      patterns = [
        new RegExp(`^${lead}(?:完成了|完成|做完了|做完|勾选|标记完成|标记为已完成|设为已完成)\\s*(?:(?:任务|待办|日程)\\s*)?${quote}(.+?)${close}$`),
        new RegExp(`^${lead}${quote}(.+?)${close}\\s*(?:(?:这个|这条)?(?:任务|待办|日程))?\\s*(?:(?:标记为|标记成|设为|设置为|改为)\\s*)?(?:已经完成|已完成|完成了|完成|做完了|做完|勾选完成)$`)
      ];
    } else {
      patterns = [
        new RegExp(`^${lead}(?:撤销完成|撤销已完成|取消完成|取消已完成|恢复未完成|恢复待办|恢复|重新打开|改回待办)\\s*(?:(?:任务|待办|日程)\\s*)?${quote}(.+?)${close}$`),
        new RegExp(`^${lead}${quote}(.+?)${close}\\s*(?:(?:这个|这条)?(?:任务|待办|日程))?\\s*(?:(?:改回|设为|设置为|恢复(?:为|成)?)\\s*)?(?:未完成|待办)$`)
      ];
    }
    for (const pattern of patterns) {
      const match = value.match(pattern);
      if (match) return {recognized:true, name:cleanTaskTarget(match[1])};
    }
    const normalized = value.replace(/^(?:请|麻烦)?(?:帮我)?/, '').trim();
    const startsWithVerb = kind === 'delete' ? /^(?:把)?(?:删除|删掉|删去|移除|去掉|取消)/ : kind === 'complete' ? /^(?:把)?(?:完成了|完成|做完了|做完|勾选|标记完成|标记为已完成|设为已完成)/ : /^(?:把)?(?:撤销完成|撤销已完成|取消完成|取消已完成|恢复未完成|恢复待办|恢复|重新打开|改回待办)/;
    const endsWithVerb = kind === 'delete' ? /(?:删除|删掉|删去|移除|去掉|取消)(?:掉)?$/ : kind === 'complete' ? /(?:已经完成|已完成|完成了|完成|做完了|做完|勾选完成)$/ : /(?:未完成|待办)$/;
    return startsWithVerb.test(normalized) || endsWithVerb.test(normalized) ? {recognized:true, name:''} : null;
  }
  function tryDelete(text, tasks) {
    const parsed = taskActionTarget(text, 'delete');
    if (!parsed) return null;
    if (!parsed.name || parsed.name.length < 2) return '你想删除哪一项任务？请把任务名称告诉我。';
    const candidates = matchingTasks(parsed.name, tasks);
    if (candidates.length === 1) {
      const deleted = window.ShixuAgentBridge.deleteTask(candidates[0].id);
      return deleted ? `已从本机清单删除「${deleted.title}」。` : '删除没有成功，请刷新清单后再试。';
    }
    if (candidates.length > 1) return `我找到多项相近任务：${candidates.map(task=>`「${task.title}」`).join('、')}。请说出更完整的名称，我不会猜着删除。`;
    return `我没有在清单里找到「${parsed.name}」，没有删除任何任务。`;
  }
  function tryComplete(text, tasks, desiredDone = true) {
    if (desiredDone && /完成情况|完成率|完成进度|完成了多少|进度/.test(text)) return null;
    const parsed = taskActionTarget(text, desiredDone ? 'complete' : 'reopen');
    if (!parsed) return null;
    if (!parsed.name || parsed.name.length < 2) return `你想${desiredDone ? '完成' : '恢复'}哪一项任务？请把任务名称告诉我。`;
    const candidates = matchingTasks(parsed.name, tasks);
    const eligible = candidates.filter(task => task.done !== desiredDone);
    if (eligible.length === 1) {
      window.ShixuAgentBridge.toggleTask(eligible[0].id);
      return desiredDone ? `好，已将「${eligible[0].title}」标记为完成。` : `已将「${eligible[0].title}」恢复为待办。`;
    }
    if (eligible.length > 1) return `我找到多项相近任务：${eligible.map(task=>`「${task.title}」`).join('、')}。请把任务名称说得更具体一些。`;
    if (candidates.length) return desiredDone ? `「${candidates[0].title}」已经是已完成状态。` : `「${candidates[0].title}」已经是待办状态。`;
    return `我没有在清单里找到「${parsed.name}」，没有更改任何任务。`;
  }
  function parseTime(text) {
    const match = text.match(/(?:上午|早上|中午|下午|晚上|凌晨)?\s*(\d{1,2})(?:[:：点时](\d{2})?)\s*(?:分)?/);
    if (!match) return '';
    let hour=Number(match[1]); const minute=Number(match[2]||0); const period=text.slice(Math.max(0,match.index-4),match.index+match[0].length);
    if (/下午|晚上/.test(period) && hour<12) hour+=12;
    if (/凌晨|早上|上午/.test(period) && hour===12) hour=0;
    return hour<=23 && minute<=59 ? `${pad(hour)}:${pad(minute)}` : '';
  }
  function tryReschedule(text, tasks) {
    const match=text.trim().match(/^(?:请|麻烦)?(?:帮我)?把\s*(.+?)\s*(?:改到|改为|调整到|延到|挪到|移到)\s*(今天|明天|后天|大后天|20\d{2}[年/.\-]\d{1,2}[月/.\-]\d{1,2}日?)(.*)$/);
    if (!match) return null;
    const name=match[1].replace(/[「」“”"']/g,'').trim();
    if (name.length<2) return null;
    const candidates=tasks.filter(task=>task.title.includes(name)||name.includes(task.title));
    if (candidates.length>1) return `我找到多项相近任务：${candidates.map(t=>`「${t.title}」`).join('、')}。请把任务名称说得更具体一些。`;
    if (!candidates.length) return `我没有在清单里找到「${name}」。可以先确认一下任务名称。`;
    const date=dateForRequest(match[2]);
    const time=parseTime(match[2]+match[3]);
    const updated=window.ShixuAgentBridge.updateTask(candidates[0].id,{date,...(time?{time}:{})});
    return updated ? `已将「${updated.title}」调整到${formatDate(updated.date)}${updated.time?' '+updated.time:''}。` : '这项安排暂时没有更新成功，请再试一次。';
  }
  function tryAdd(text) {
    const normalized = text.trim();
    const startsWithCreateCommand = /^(?:请|麻烦)?(?:帮我)?(?:添加|新增|创建|记下|记住|安排)(?:一个|一项|一条)?(?:任务|日程|待办)?/.test(normalized);
    const questionLike = /[？?]/.test(normalized) || /(?:有什么|有哪些|有啥|有没有|是否有|是什么|是啥|几项任务|任务是什么|任务是啥|能告诉我|帮我看看|帮我查)/.test(normalized);
    if (questionLike && !startsWithCreateCommand) return null;
    const command = /^(?:请|麻烦)?(?:帮我)?(?:添加|新增|创建|记下|记住|安排)(?:一个|一项|一条)?(?:任务|日程|待办)?\s*[：:，,]?\s*(.+)$/;
    const leadingWhen = /^(?:请|麻烦)?(?:帮我)?(.+?)(?:帮我)?(?:添加|新增|创建|记下|记住|安排)(?:一个|一项|一条)?(?:任务|日程|待办)?\s*(.+)$/;
    const match = normalized.match(command);
    const reversed = match ? null : normalized.match(leadingWhen);
    if (!match && !reversed) return null;
    let raw = (match ? match[1] : `${reversed[1]} ${reversed[2]}`).trim().replace(/[。！!？?]+$/,'');
    if (!raw || /^(?:一下|今天的任务|我的日程|今天日程|(?:今天|明天|后天|大后天|本周|下周)(?:的)?(?:任务|日程|安排)?)$/.test(raw)) return null;
    const date = dateForRequest(raw);
    const time = parseTime(raw);
    let title=raw.replace(/20\d{2}[年/.\-]\d{1,2}[月/.\-]\d{1,2}日?/g,' ').replace(/大后天|后天|明天|明日|今天|今日/g,' ').replace(/(?:上午|早上|中午|下午|晚上|凌晨)\s*\d{1,2}(?:(?:[:：]\d{2})|点\d{0,2}|时\d{0,2})?|\b\d{1,2}[:：]\d{2}\b/g,' ').replace(/(?:帮我|请|记得|安排一下|安排|任务是|日程是|添加|新增|创建|记下|记住)/g,' ').replace(/[，,：:]/g,' ').replace(/\s+/g,' ').trim();
    if (title.length<2 || /^(一下|今天|明天|后天|本周|下周|建议|安排建议|计划建议|怎么安排|规划(?:一下)?)$/.test(title)) return null;
    const category=/复习|课程|作业|阅读|学习|练习|考试/.test(title)?'学习':/买|取|洗|打扫|家|运动|吃饭|医生|牙医/.test(title)?'生活':'工作';
    const priority=/重要|优先|尽快|紧急/.test(raw)?'high':'medium';
    const item=window.ShixuAgentBridge.addTask({title,date,time,category,priority});
    return item ? `记下了：「${item.title}」安排在${formatDate(item.date)}${item.time?' '+item.time:''}，已加入清单。` : null;
  }
  function isAgentIntroduction(text) {
    return /(?:你是谁|你是什么(?:助手|应用|模型)?|你叫什么名字?|介绍一下你自己|自我介绍|你会什么|你有什么本事|你能做什么|你可以做什么|你能帮我做什么|你可以帮我做什么)/.test(text);
  }
  function isDeterministicLocalIntent(text) {
    if (isAgentIntroduction(text) || /帮助|能做什么|怎么用/.test(text) || /规划|安排建议|怎么安排|给我安排建议|帮我规划/.test(text)) return true;
    if ((/本周|这周|一周/.test(text) && /日程|安排|任务|完成|计划|有哪些|查看|看看/.test(text)) || (/下周/.test(text) && /日程|安排|任务|计划|有哪些|查看|看看/.test(text))) return true;
    if ((/明天|后天|大后天/.test(text) && /日程|安排|任务|计划|有什么|有哪些|查看|看看/.test(text)) || (/昨天|昨日/.test(text) && /日程|安排|任务|完成|有哪些|查看|看看/.test(text))) return true;
    if (/完成情况|完成率|完成进度|进度|做得怎么样/.test(text) || (/今天|今日/.test(text) && /日程|安排|任务|有什么|有哪些|查看|看看/.test(text))) return true;
    return /画像|记得我|记忆/.test(text);
  }
  function localReply(text) {
    const tasks=window.ShixuAgentBridge.getTasks();
    const lower=text.toLowerCase();
    if (isAgentIntroduction(text)) return '我是拾序 Agent，可以帮你查看今天、明天和本周的任务，汇总完成情况，也能新增、完成或恢复、改期和删除本机清单中的任务。任务操作会先匹配清楚，不会猜着修改。';
    if (/规划|安排建议|怎么安排|给我安排建议|帮我规划/.test(text)) return planForToday(window.ShixuAgentBridge.getTasks());
    if (/本周|这周|一周/.test(text) && /日程|安排|任务|完成|计划|有哪些|查看|看看/.test(text)) return summarizeWeek(tasks,monday(today()));
    if (/下周/.test(text) && /日程|安排|任务|计划|有哪些|查看|看看/.test(text)) return summarizeWeek(tasks,addDays(monday(today()),7));
    if (/明天|后天|大后天/.test(text) && /日程|安排|任务|计划|有什么|有哪些|查看|看看/.test(text)) return summarizeDay(dateForRequest(text),tasks);
    if (/昨天|昨日/.test(text) && /日程|安排|任务|完成|有哪些|查看|看看/.test(text)) return summarizeDay(dateForRequest(text),tasks);
    if (/完成情况|完成率|完成进度|进度|做得怎么样/.test(text)) {
      const dayItems=tasks.filter(task=>task.date===today());
      const overdue=tasks.filter(task=>!task.done&&task.date<today()).length;
      const allDone=tasks.filter(task=>task.done).length;
      let reply=`今天：${completionLine(dayItems)}\n全部清单：${completionLine(tasks)}\n目前有 ${overdue} 项逾期未完成。`;
      if (!allDone && tasks.length) reply+=' 完成一项后，进度会自动更新。';
      return reply;
    }
    if (/今天|今日/.test(text) && /日程|安排|任务|有什么|有哪些|查看|看看/.test(text)) return summarizeDay(today(),tasks);
    if (/画像|记得我|记忆/.test(text)) return profileText(tasks);
    if (/帮助|能做什么|怎么用/.test(text)) return '我可以查看今天、明天或本周的安排，统计完成情况；也能直接操作本机清单：新增任务、完成或恢复任务、调整日期/时间、删除任务。试试说“明天下午3点记下复习课程”“完成整理书桌”“把开会改到后天”或“删除整理书桌”。删除和状态变更只会在任务名称匹配清楚时执行。';
    return '我在这里帮你一起理清安排。可以问我“今天有哪些任务”或“本周完成情况”，也可以直接说“记下明天上午10点开会”“完成某项任务”“把某项任务改到后天”或“删除某项任务”。任务操作会直接更新这台设备上的本机清单。';
  }
  function profileText(tasks=window.ShixuAgentBridge.getTasks()) {
    const done=tasks.filter(t=>t.done);
    const categories={};
    done.forEach(t=>categories[t.category]=(categories[t.category]||0)+1);
    const favorite=Object.entries(categories).sort((a,b)=>b[1]-a[1])[0]?.[0];
    const pending=tasks.filter(t=>!t.done).length;
    const memoryPart=memory.trim()?`\n你主动告诉我的记忆：${memory.trim()}`:'';
    const facts=tasks.length?`从当前 ${tasks.length} 条清单记录看，已完成 ${done.length} 条、待完成 ${pending} 条${favorite?`；已完成事项较多的分类是「${favorite}」`:''}。这些只反映当前清单，不代表完整的个人偏好或性格。`:'目前还没有足够的清单记录形成画像。';
    return `${facts}${memoryPart}`;
  }
  function buildTaskContext() {
    const tasks=window.ShixuAgentBridge.getTasks();
    const next=tasks.filter(t=>!t.done&&t.date>=today()).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'99:99').localeCompare(b.time||'99:99')).slice(0,25);
    return `当前日期：${today()}。本地任务总数 ${tasks.length}，已完成 ${tasks.filter(t=>t.done).length}，未完成 ${tasks.filter(t=>!t.done).length}。接下来最多25项未完成安排：${JSON.stringify(next.map(({title,note,date,time,category,priority,done})=>({title,note,date,time,category,priority,done})))}。用户保存的记忆：${memory||'（未填写）'}。本地已执行的操作结果：`;
  }
  const LOCAL_INPUT_BUDGET = 680;
  function localCharCost(char) {
    const code=char.codePointAt(0);
    if (/\s/u.test(char)) return 0.25;
    if ((code>=0x2e80&&code<=0x9fff)||(code>=0xf900&&code<=0xfaff)||(code>=0x3040&&code<=0x30ff)||(code>=0xac00&&code<=0xd7af)) return 1.15;
    if (/[A-Za-z0-9]/.test(char)) return 0.36;
    return code<0x80?0.8:1;
  }
  function estimateLocalTokens(value) {
    let score=0;
    for (const char of String(value||'')) score+=localCharCost(char);
    return Math.ceil(score);
  }
  function clipLocalText(value,budget) {
    const input=String(value||'').trim();
    if (!input||budget<=0) return '';
    let output='',score=0,clipped=false;
    for (const char of input) {
      const cost=localCharCost(char);
      if (score+cost>budget) { clipped=true; break; }
      output+=char; score+=cost;
    }
    output=output.trimEnd();
    return clipped&&output?`${output}…`:output;
  }
  function buildCompactLocalTaskContext() {
    const tasks=window.ShixuAgentBridge.getTasks();
    const pending=tasks.filter(task=>!task.done);
    const next=pending.filter(task=>task.date>=today()).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'99:99').localeCompare(b.time||'99:99')).slice(0,4);
    const items=next.map(task=>`${task.date||'未定'}${task.time?` ${task.time}`:''} ${clipLocalText(task.title,28)}`).join('；');
    return clipLocalText(`待办${pending.length}项；近期：${items||'暂无近期安排'}`,130);
  }
  function makeCompactLocalInput(text,actionResult) {
    const baseSystem='你是拾序的日程助理，用简体中文简洁回答。仅依据提供的信息，不编造清单事实或声称已修改任务；任务操作由本机规则执行，不推断个人特征。';
    let taskContext=buildCompactLocalTaskContext();
    let savedMemory=clipLocalText(memory,72);
    let result=clipLocalText(actionResult,72);
    let history=messages.slice(-3,-1).map(item=>`${item.role==='user'?'用户':'助理'}：${clipLocalText(item.text,48)}`).filter(Boolean).join('\n');
    let current=clipLocalText(text,280);
    const build=()=>({
      system:`${baseSystem}\n日期：${today()}。${taskContext?`清单：${taskContext}。`:''}${savedMemory?`记忆：${savedMemory}。`:''}${result?`本机处理摘要：${result}`:''}`,
      prompt:`${history?`最近一轮对话：${history}\n`:''}用户：${current}\n请直接简短回复。`
    });
    let input=build(),guard=0;
    while (estimateLocalTokens(input.system)+estimateLocalTokens(input.prompt)+32>LOCAL_INPUT_BUDGET&&guard++<40) {
      if (history) history='';
      else if (taskContext) taskContext=clipLocalText(taskContext,Math.max(0,estimateLocalTokens(taskContext)-24));
      else if (result) result=clipLocalText(result,Math.max(0,estimateLocalTokens(result)-24));
      else if (savedMemory) savedMemory=clipLocalText(savedMemory,Math.max(0,estimateLocalTokens(savedMemory)-24));
      else if (current) current=clipLocalText(current,Math.max(0,estimateLocalTokens(current)-24));
      else break;
      input=build();
    }
    if (estimateLocalTokens(input.system)+estimateLocalTokens(input.prompt)+32>LOCAL_INPUT_BUDGET) {
      input={system:baseSystem,prompt:`用户：${clipLocalText(text,240)}\n请直接简短回复。`};
    }
    return input;
  }
  function endpointUrl() {
    let url=(settings.endpoint||'').trim().replace(/\/+$/,'');
    if (!/^https:\/\//i.test(url)) throw new Error('模型接口地址必须使用 HTTPS。');
    if (/\/chat\/completions$/i.test(url)) return url;
    return `${url}${/\/v1$/i.test(url)?'':'/v1'}/chat/completions`;
  }
  async function modelReply(text, actionResult) {
    const url=endpointUrl();
    if (!settings.model || !settings.apiKey) throw new Error('请先在 Agent 设置中填写模型名称和 API Key。');
    const system=`你是拾序 App 的日程 Agent。用简体中文、简洁友好地回复。不得编造清单里没有的数据；可以根据任务摘要做建议，但不要声称已修改任务。任务变更由本机任务工具执行。不要推断用户的性格、健康、身份或生活状况。${buildTaskContext()}${actionResult||'无'}`;
    const history=messages.slice(-11,-1).map(item=>({role:item.role,content:item.text}));
    const payload={model:settings.model,messages:[{role:'system',content:system},...history,{role:'user',content:text}],temperature:0.5};
    let response;
    if (window.ShixuModelBridge?.request) response=await requestModelViaAndroid(url,payload);
    else {
      const controller=new AbortController(); const timeout=setTimeout(()=>controller.abort(),25000);
      try { response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${settings.apiKey}`},body:JSON.stringify(payload),signal:controller.signal}); }
      finally { clearTimeout(timeout); }
    }
    if (!response.ok) { let detail=''; try { const body=await response.json(); detail=body.error?.message||''; } catch (_) {} throw new Error(`模型服务返回 ${response.status}${detail?`：${detail}`:''}`); }
    const data=await response.json(); const answer=data.choices?.[0]?.message?.content;
    if (typeof answer!=='string' || !answer.trim()) throw new Error('模型服务没有返回可显示的回复。');
    return answer.trim();
  }
  async function localModelReply(text, actionResult) {
    if (!localModelStatus.supported) throw new Error('此设备暂不支持 LiteRT-LM 本机推理。');
    if (!localModelStatus.downloaded) throw new Error('本机模型尚未下载，请先在 Agent 设置中下载 MiniCPM5-1B。');
    const input=makeCompactLocalInput(text,actionResult);
    try {
      return await requestLocalModelViaAndroid(input.system,input.prompt);
    } catch (error) {
      if (!/上下文长度超限|token ids are too long|maximum number of tokens allowed/i.test(String(error?.message||error))) throw error;
      const minimalSystem='你是拾序的日程助理，用简体中文简洁回答。不要编造事实。';
      const minimalPrompt=`用户：${clipLocalText(text,240)}\n请直接简短回复。`;
      return requestLocalModelViaAndroid(minimalSystem,minimalPrompt);
    }
  }
  async function handleSend(text) {
    if (busy) return;
    busy=true; $('#chat-send').disabled=true; appendMessage('user',text); showTyping(true);
    const tasks=window.ShixuAgentBridge.getTasks();
    let actionResult=tryAdd(text);
    if (actionResult === null) actionResult=tryDelete(text,tasks);
    if (actionResult === null) actionResult=tryComplete(text,tasks,true);
    if (actionResult === null) actionResult=tryComplete(text,tasks,false);
    if (actionResult === null) actionResult=tryReschedule(text,tasks);
    const handledTaskAction=actionResult !== null;
    if (!handledTaskAction) actionResult=localReply(text);
    const deterministicLocalIntent=!handledTaskAction && isDeterministicLocalIntent(text);
    let reply=actionResult;
    if (settings.provider==='minicpm' && !handledTaskAction && !deterministicLocalIntent) {
      try { reply=await localModelReply(text,null); }
      catch (error) { reply=`${actionResult}\n\n（本机模型暂不可用：${error.message || '请检查模型下载和设备内存'}。这条消息及清单数据没有发送到网络。）`; }
    } else if (settings.provider==='custom' && !handledTaskAction) {
      try { reply=await modelReply(text,actionResult); }
      catch (error) { reply=`${actionResult}\n\n（连接模型失败：${error.message || '请检查网络和接口设置'}。这条消息仍已由本地助理处理；也可以切回离线模式。）`; }
    }
    showTyping(false); appendMessage('assistant',reply); busy=false; $('#chat-send').disabled=false; $('#chat-input').focus(); refresh();
  }
  function refresh() {
    const connected=settings.provider==='custom'&&settings.model&&settings.apiKey;
    const onDeviceModel=settings.provider==='minicpm';
    $('#agent-model-status').textContent=onDeviceModel?'MiniCPM5-1B · 本机运行':connected?`已选模型 · ${settings.model}`:'本地助理 · 数据仅保存在此设备';
    $('#chat-privacy').textContent=onDeviceModel?'开放式对话由本机 MiniCPM5-1B 处理，不会发送到模型服务；任务查询和 Agent 自我介绍由本机规则直接回答，新增、完成/恢复、改期和删除也仍由本机规则执行。首次下载模型时会连接 Hugging Face。':connected?'外部模型用于一般对话；明确的新增、完成/恢复、改期和删除由本机工具执行，不会发送给模型。':'离线模式：对话和任务都只保存在本机。';
    renderMessages();
  }
  function evaluation() {
    const tasks=window.ShixuAgentBridge.getTasks();
    const now=Date.now(); const since=now-30*86400000;
    const recent=tasks.filter(t=>(Number(t.createdAt)||0)>=since||(Number(t.completedAt)||0)>=since);
    const base=recent.length?recent:tasks;
    const done=base.filter(t=>t.done).length; const rate=base.length?Math.round(done/base.length*100):0;
    const overdue=tasks.filter(t=>!t.done&&t.date<today()).length;
    const categoryCount={}; done && base.filter(t=>t.done).forEach(t=>categoryCount[t.category]=(categoryCount[t.category]||0)+1);
    const leading=Object.entries(categoryCount).sort((a,b)=>b[1]-a[1])[0]?.[0];
    let observation=base.length?`在${recent.length?'最近30天新增或完成的':'当前全部'} ${base.length} 项记录中，完成了 ${done} 项（${rate}%）。`:'目前清单记录较少，先不做完成节奏判断。';
    let strength=done?`你已经推进了 ${done} 项任务；${leading?`「${leading}」是已完成任务中较常见的类别，`:' '}说明清单里有不少事项在逐步落地。`:'可以从一件容易开始的小事入手，建立可持续的节奏。';
    let suggestion=overdue?`有 ${overdue} 项日期已过但仍未完成。建议先确认哪些仍重要，再调整日期或归档，不必一次全部处理。`:'当前逾期未完成的记录为 0 项。可以继续给重要事项预留时间，也给计划保留机动空间。';
    return {observation,strength,suggestion,rate,done,total:base.length,overdue,leading};
  }
  function settingsPanel(tab) {
    if (tab==='model') {
      const custom=settings.provider==='custom';
      const onDeviceModel=settings.provider==='minicpm';
      const selectedLocal=!custom&&!onDeviceModel;
      return `<div class="settings-panel"><h3>选择 Agent 使用方式</h3><label class="settings-field"><span>模型来源</span><select id="model-provider"><option value="local" ${selectedLocal?'selected':''}>本地助理（离线，不发送数据）</option><option value="minicpm" ${onDeviceModel?'selected':''} ${localModelStatus.supported?'':'disabled'}>本机 MiniCPM5-1B（首次下载约 756 MiB）</option><option value="custom" ${custom?'selected':''}>自定义 OpenAI 兼容模型</option></select></label><div id="local-model-fields" ${onDeviceModel?'':'hidden'}><div class="local-model-card"><strong>MiniCPM5-1B · INT4 量化</strong><p>模型权重不会打进 APK。首次使用需手动下载约 756 MiB，下载完成后普通问答可完全在本机运行；任务操作仍由本机规则执行。</p><p id="local-model-status" role="status" aria-live="polite">正在读取模型状态…</p><progress id="local-model-progress" max="100" value="0" hidden></progress><div class="settings-actions"><button type="button" id="download-local-model" class="primary">下载模型（约 756 MiB）</button><button type="button" id="cancel-local-model" hidden>取消下载</button><button type="button" id="delete-local-model" class="danger" hidden>删除模型</button></div></div></div><div id="custom-model-fields" ${custom?'':'hidden'}><label class="settings-field"><span>接口地址（HTTPS）</span><input id="model-endpoint" type="url" value="${safe(settings.endpoint||'')}" placeholder="https://api.example.com/v1" autocomplete="url"></label><label class="settings-field"><span>模型名称</span><input id="model-name" value="${safe(settings.model||'')}" placeholder="例如：gpt-4o-mini" autocomplete="off"></label><label class="settings-field"><span>API Key</span><input id="model-api-key" type="password" placeholder="${settings.apiKey?'已保存；留空保持不变':'粘贴你的 API Key'}" autocomplete="new-password"></label><div class="settings-warning">普通对话会将聊天内容、最多 25 项未完成任务摘要和你填写的记忆发送到上述服务。新增、完成/恢复、改期和删除由本机工具执行，不会发送给模型。API Key 仅保存在本机浏览器存储中（未加密），请只填写你信任的服务。</div><label class="settings-check"><input id="model-consent" type="checkbox" ${custom?'checked':''}><span>我了解启用后普通对话和任务摘要会发送至上述模型服务。</span></label></div><div class="settings-actions"><button type="button" id="save-model" class="primary">保存设置</button></div><p>任务新增、完成/恢复、改期和删除始终由本机清单工具处理。</p></div>`;
    }
    if (tab==='memory') {
      return `<div class="settings-panel"><h3>Agent 的记忆</h3><p>这里是你主动提供、保存在本机的备注。可写偏好的计划方式或需要记住的事项；随时可编辑或清空。</p><label class="settings-field"><span>给 Agent 的记忆</span><textarea id="agent-memory" maxlength="1200" placeholder="例如：我希望日程不要排得太满，上午更适合处理需要专注的工作。">${safe(memory)}</textarea></label><div class="memory-note"><strong>当前对你的画像</strong><br>${safe(profileText())}<br><br>画像只根据这台设备上当前清单和你填写的记忆生成，不会推断清单以外的个人特征。</div><div class="settings-actions"><button type="button" id="clear-memory" class="danger">清空记忆</button><button type="button" id="save-memory" class="primary">保存记忆</button></div></div>`;
    }
    const r=evaluation();
    return `<div class="settings-panel"><h3>Agent 对你的综合评价</h3><p>以下是对拾序当前任务记录的观察，不是对你个人能力或性格的判断。</p><div class="review-grid"><div class="review-card"><span>观察范围</span><strong>${r.total?`${r.total} 项记录`:'记录不足'}</strong></div><div class="review-card"><span>记录内完成比例</span><strong>${r.total?`${r.rate}%（${r.done}/${r.total}）`:'暂不可判断'}</strong></div><div class="review-card"><span>已完成任务常见分类</span><strong>${safe(r.leading||'暂未形成明显记录')}</strong></div><div class="review-card"><span>逾期未完成</span><strong>${r.overdue} 项</strong></div></div><div class="review-summary"><strong>观察：</strong>${safe(r.observation)}<br><strong>值得肯定：</strong>${safe(r.strength)}<br><strong>可以尝试：</strong>${safe(r.suggestion)}</div><p>完成比例以${r.total?'最近 30 天新增或完成的记录为主；样本为空时使用当前全部清单':'当前记录较少，暂不做判断'}，仅供回顾参考。</p></div>`;
  }
  function renderSettings(tab='model') {
    $$('.settings-tab').forEach(button=>button.classList.toggle('active',button.dataset.settingsTab===tab));
    $('#settings-content').innerHTML=settingsPanel(tab);
    if (tab==='model') {
      refreshLocalModelStatus();
      $('#model-provider').addEventListener('change',event=>{
        $('#custom-model-fields').hidden=event.target.value!=='custom';
        $('#local-model-fields').hidden=event.target.value!=='minicpm';
        if (event.target.value==='minicpm') refreshLocalModelStatus();
      });
      $('#download-local-model').addEventListener('click',()=>{
        refreshLocalModelStatus();
        if (!localModelStatus.supported) { window.ShixuAgentBridge.showToast('此设备不支持本机模型下载与推理'); return; }
        if (localModelStatus.downloaded) { window.ShixuAgentBridge.showToast('本机模型已就绪'); return; }
        window.ShixuLocalModelBridge?.download();
      });
      $('#cancel-local-model').addEventListener('click',()=>window.ShixuLocalModelBridge?.cancelDownload());
      $('#delete-local-model').addEventListener('click',()=>window.ShixuLocalModelBridge?.deleteModel());
      $('#save-model').addEventListener('click',()=>{
        const provider=$('#model-provider').value;
        if (provider==='custom') {
          const endpoint=$('#model-endpoint').value.trim(); const model=$('#model-name').value.trim(); const apiKey=$('#model-api-key').value.trim()||settings.apiKey;
          if (!/^https:\/\//i.test(endpoint)) { window.ShixuAgentBridge.showToast('请输入 HTTPS 接口地址'); return; }
          if (!model||!apiKey) { window.ShixuAgentBridge.showToast('请填写模型名称和 API Key'); return; }
          if (!$('#model-consent').checked) { window.ShixuAgentBridge.showToast('请先确认外部模型的数据发送说明'); return; }
          settings={provider,endpoint,model,apiKey};
          window.ShixuLocalModelBridge?.unload();
        } else if (provider==='minicpm') {
          refreshLocalModelStatus();
          if (!localModelStatus.supported) { window.ShixuAgentBridge.showToast('此设备暂不支持 LiteRT-LM 本机推理'); return; }
          if (!localModelStatus.downloaded) { window.ShixuAgentBridge.showToast('请先手动下载 MiniCPM5-1B，再启用本机模型'); return; }
          settings={...settings,provider:'minicpm'};
        } else {
          settings={...settings,provider:'local'};
          window.ShixuLocalModelBridge?.unload();
        }
        try { localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings)); } catch (_) { window.ShixuAgentBridge.showToast('保存失败，请检查设备存储空间'); return; }
        refresh(); closeSettings(); window.ShixuAgentBridge.showToast(settings.provider==='local'?'已切换到离线助理':settings.provider==='minicpm'?'已切换到本机 MiniCPM5-1B':'模型设置已保存');
      });
    } else if (tab==='memory') {
      $('#save-memory').addEventListener('click',()=>{ memory=$('#agent-memory').value.trim(); try{localStorage.setItem(MEMORY_KEY,memory);}catch(_){} renderSettings('memory'); refresh(); window.ShixuAgentBridge.showToast('记忆已保存在本机'); });
      $('#clear-memory').addEventListener('click',()=>{memory='';localStorage.removeItem(MEMORY_KEY);renderSettings('memory');refresh();window.ShixuAgentBridge.showToast('已清空 Agent 记忆');});
    }
  }
  function openSettings(tab='model') { $('#agent-settings-backdrop').hidden=false; document.body.style.overflow='hidden'; renderSettings(tab); }
  function closeSettings() { $('#agent-settings-backdrop').hidden=true; document.body.style.overflow=''; }
  function init() {
    renderMessages(); refresh();
    $('#chat-form').addEventListener('submit',event=>{event.preventDefault();const input=$('#chat-input');const text=input.value.trim();if(!text)return;input.value='';input.style.height='';handleSend(text);});
    $('#chat-input').addEventListener('input',event=>{event.target.style.height='auto';event.target.style.height=`${Math.min(event.target.scrollHeight,110)}px`;});
    $('#chat-input').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();$('#chat-form').requestSubmit();}});
    $('#quick-prompts').addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;$('#chat-input').value=button.textContent;$('#chat-form').requestSubmit();});
    $('#agent-settings-btn').addEventListener('click',()=>openSettings());
    $('#agent-settings-close').addEventListener('click',closeSettings);
    $('#agent-settings-backdrop').addEventListener('click',event=>{if(event.target.id==='agent-settings-backdrop')closeSettings();});
    $$('.settings-tab').forEach(button=>button.addEventListener('click',()=>renderSettings(button.dataset.settingsTab)));
    $('#agent-clear-chat').addEventListener('click',()=>{messages=[];saveMessages();renderMessages();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('#agent-settings-backdrop').hidden)closeSettings();});
  }
  window.ShixuAgent={refresh};
  init();
})();
