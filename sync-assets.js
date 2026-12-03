#!/usr/bin/env node
/**
 * Web → Android assets/www 同步脚本。
 * 在 Gradle 构建前运行，确保 Web 资源与 Android 内嵌版本一致。
 * 用法：node sync-assets.js [--check]
 *   --check  只检查不写入，有差异时 exit 1
 *
 * assets/www 是生成物，不入库。首次构建时目录可能不存在，这里会自己创建。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname);
const DST = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www');

// 必须与「应用实际加载的文件」一致：index.html 引用的资源 + sw.js 的 CORE 清单 + sw.js 自身。
// tests/sync-assets.test.js 会校验这份列表没有遗漏，新增根目录资源时它会失败提醒。
const FILES = [
  'index.html',
  'styles.css',
  'schedule.css',
  'app.js',
  'courses.js',
  'records.js',
  'course-import.js',
  'timetable-render.js',
  'widget-snapshot.js',
  'sw.js',
  'manifest.json',
  'icon.svg',
];

function main() {
  const check = process.argv.includes('--check');

  if (!fs.existsSync(DST)) {
    if (check) {
      // 生成物尚未构建：无从比较，交由构建时的 preBuild 生成。不算失败。
      console.log('assets/www 尚未生成（构建时会自动创建），跳过一致性检查。');
      return;
    }
    fs.mkdirSync(DST, { recursive: true });
  }

  let drift = 0;
  for (const file of FILES) {
    const src = path.join(ROOT, file);
    const dst = path.join(DST, file);

    // 列表里写了但源文件不存在，说明 FILES 写错了或文件被删——静默跳过会掩盖真问题。
    if (!fs.existsSync(src)) {
      console.error(`源文件不存在: ${file}`);
      drift++;
      continue;
    }

    const srcContent = fs.readFileSync(src, 'utf8');
    const dstContent = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : null;

    if (dstContent === srcContent) continue;

    if (check) {
      console.error(dstContent === null ? `MISSING in Android: ${file}` : `DRIFT: ${file} — Android copy is stale`);
      drift++;
    } else {
      fs.writeFileSync(dst, srcContent);
      console.log(dstContent === null ? `ADDED: ${file}` : `SYNCED: ${file}`);
    }
  }

  if (check) {
    if (drift > 0) {
      console.error(`\n${drift} file(s) out of sync. Run: node sync-assets.js`);
      process.exit(1);
    }
    console.log('All assets in sync.');
  } else {
    console.log('Sync complete.');
  }
}

if (require.main === module) main();

module.exports = { FILES, DST };
