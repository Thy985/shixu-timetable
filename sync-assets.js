#!/usr/bin/env node
/**
 * Web → Android assets/www 同步脚本。
 * 在 Gradle 构建前运行，确保 Web 资源与 Android 内嵌版本一致。
 * 用法：node sync-assets.js [--check]
 *   --check  只检查不写入，有差异时 exit 1
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname);
const SRC = path.join(ROOT, 'app.js'); // web root files
const DST = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'www');

const FILES = ['app.js', 'index.html', 'styles.css', 'sw.js', 'course-import.js', 'courses.js', 'timetable-render.js', 'widget-snapshot.js'];

const check = process.argv.includes('--check');

if (!fs.existsSync(DST)) {
  console.error(`Android assets 目录不存在: ${DST}`);
  process.exit(1);
}

let drift = 0;
for (const file of FILES) {
  const src = path.join(ROOT, file);
  const dst = path.join(DST, file);
  if (!fs.existsSync(src)) continue;
  if (!fs.existsSync(dst)) {
    // 新增的 Web 文件第一次同步时目标端还不存在：--check 报缺失，正常模式直接复制。
    if (check) {
      console.error(`MISSING in Android: ${file}`);
      drift++;
    } else {
      fs.writeFileSync(dst, fs.readFileSync(src));
      console.log(`ADDED: ${file}`);
    }
    continue;
  }
  const srcContent = fs.readFileSync(src, 'utf8');
  const dstContent = fs.readFileSync(dst, 'utf8');
  if (srcContent !== dstContent) {
    if (check) {
      console.error(`DRIFT: ${file} — Android copy is stale`);
      drift++;
    } else {
      fs.writeFileSync(dst, srcContent);
      console.log(`SYNCED: ${file}`);
    }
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
