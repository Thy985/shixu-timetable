(() => {
  'use strict';
  // 记录数据层：纯函数，便于单测（无 DOM/localStorage 依赖）。
  // RecordEntry = { id, content, createdAt, updatedAt, source:'manual'|'agent', linkedTaskId:null }
  // 600 对"一句话想法"偏紧，复杂复盘也常超过；放宽到 2000，仍保留硬上限防止误粘贴长文。
  const MAX_LENGTH = 2000;
  const uid = () => (globalThis.crypto?.randomUUID?.() || `r${Date.now()}${Math.random().toString(16).slice(2)}`);
  const normalizeContent = value => String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, MAX_LENGTH);

  function normalizeRecords(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(item => item && typeof item === 'object').map(item => {
      const createdAt = Number.isFinite(item.createdAt) ? item.createdAt : Date.now();
      return {
        id: String(item.id || uid()),
        content: normalizeContent(item.content),
        createdAt,
        updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : createdAt,
        source: item.source === 'agent' ? 'agent' : 'manual',
        linkedTaskId: typeof item.linkedTaskId === 'string' && item.linkedTaskId ? item.linkedTaskId : null
      };
    });
  }
  function createRecord(content, {now = Date.now(), source = 'manual', linkedTaskId = null} = {}) {
    const text = normalizeContent(content);
    if (!text) return null;
    return {id: uid(), content: text, createdAt: now, updatedAt: now, source: source === 'agent' ? 'agent' : 'manual', linkedTaskId: linkedTaskId || null};
  }
  function updateRecord(list, id, content, now = Date.now()) {
    const text = normalizeContent(content);
    if (!text) return list;
    return list.map(item => item.id === id ? {...item, content: text, updatedAt: now} : item);
  }
  function deleteRecord(list, id) {
    return list.filter(item => item.id !== id);
  }
  function stampOf(item) {
    return Number.isFinite(item.updatedAt) ? item.updatedAt : (Number.isFinite(item.createdAt) ? item.createdAt : 0);
  }
  // 「新者胜」合并：同 id 内容相同算跳过，内容不同则 updatedAt（缺失退 createdAt）新者覆盖。
  function mergeRecords(local, incoming) {
    const byId = new Map(local.map(item => [String(item.id), item]));
    const added = [];
    const updatedIds = new Set();
    let skipped = 0;
    for (const item of incoming) {
      const id = String(item.id);
      const current = byId.get(id);
      if (!current) { byId.set(id, item); added.push(item); continue; }
      if (current.content === item.content) { skipped += 1; continue; }
      if (stampOf(item) > stampOf(current)) { byId.set(id, item); updatedIds.add(id); }
      else skipped += 1;
    }
    const kept = local.map(item => updatedIds.has(String(item.id)) ? byId.get(String(item.id)) : item);
    return {records: [...added, ...kept], added: added.length, updated: updatedIds.size, skipped};
  }
  function searchRecords(list, keyword) {
    const q = String(keyword || '').trim().toLocaleLowerCase();
    if (!q) return list;
    return list.filter(item => item.content.toLocaleLowerCase().includes(q));
  }
  function sortNewestFirst(list) {
    return [...list].sort((a, b) => b.createdAt - a.createdAt || String(b.id).localeCompare(String(a.id)));
  }
  window.ShixuRecords = {MAX_LENGTH, normalizeRecords, createRecord, updateRecord, deleteRecord, mergeRecords, searchRecords, sortNewestFirst};
})();
