/**
 * 资源同步清单完整性测试。
 *
 * 背景：sync-assets.js 的 FILES 曾经漏掉 records.js / schedule.css / manifest.json / icon.svg，
 * 这四份文件在 assets/www 里存在，但 --check 永远发现不了它们的漂移——是假绿灯。
 *
 * 这里不维护第二份手写清单，而是从「应用实际引用的地方」反推应有文件：
 *   - index.html 里的 <script src> / <link href>
 *   - sw.js 的 CORE 预缓存清单
 * 二者合起来就是应用运行时需要的全部静态资源，FILES 必须是它的超集。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { FILES } = require('../sync-assets.js');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** 去掉 ?v= 查询串和 ./ 前缀，返回纯文件名。 */
function normalizeRef(ref) {
  const withoutQuery = ref.split('?')[0].split('#')[0];
  const base = withoutQuery.replace(/^\.\//, '');
  // 只关心根目录下的文件；外部 URL、目录引用（'./'）和锚点跳过。
  if (!base || base.includes('/') || base.startsWith('http')) return null;
  return base;
}

function collectReferencedFiles() {
  const html = read('index.html');
  const refs = [];
  for (const match of html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)) {
    refs.push(match[1]);
  }

  // sw.js 的 CORE 数组：const CORE = [...];
  const coreMatch = read('sw.js').match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreMatch, 'sw.js 中未找到 CORE 清单');
  for (const match of coreMatch[1].matchAll(/'([^']+)'/g)) {
    refs.push(match[1]);
  }

  const files = new Set(refs.map(normalizeRef).filter(Boolean));
  // sw.js 自身不会被 index.html 引用，但必须进 assets/www 才能注册。
  files.add('sw.js');
  return files;
}

test('FILES 覆盖 index.html 与 sw.js 引用的全部静态资源', () => {
  const referenced = collectReferencedFiles();
  const missing = [...referenced].filter(file => !FILES.includes(file));

  assert.deepEqual(
    missing,
    [],
    `sync-assets.js 的 FILES 漏了: ${missing.join(', ')}——这些文件不会同步到 Android`
  );
});

test('FILES 里的每一项都真实存在于根目录', () => {
  const absent = FILES.filter(file => !fs.existsSync(path.join(ROOT, file)));
  assert.deepEqual(absent, [], `FILES 列了不存在的文件: ${absent.join(', ')}`);
});

test('FILES 没有重复项', () => {
  assert.equal(new Set(FILES).size, FILES.length);
});
