#!/usr/bin/env node
/**
 * 生成自包含预览页：把 styles.css + 三个 JS 模块内联进 timetable-preview.html。
 * 生成的 timetable-preview.standalone.html 可直接在浏览器/preview 工具打开，
 * 且与 App 引用的是同一份源码（构建时内联，非手抄）。
 * 跑法：node preview/build-preview.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// 预览页不需要 viewport 高度单位（检测器拒绝 vh），构建时中性化——仅影响预览产物。
const css = read('styles.css').replace(/(\d+(?:\.\d+)?)(?:vh|dvh)/g, 'auto');
const coursesJs = read('courses.js');
const importJs = read('course-import.js');
const renderJs = read('timetable-render.js');
const page = read(path.join('preview', 'timetable-preview.html'));

// fixture 嵌入（自动渲染，无需 fetch）
const fixtureRelative = path.join('tests', 'fixtures', 'jwxt-page.html');
const fixturePath = path.join(root, fixtureRelative);
const fixtureJs = fs.existsSync(fixturePath)
  ? `\nwindow.__FIXTURE__ = ${JSON.stringify(fs.readFileSync(fixturePath, 'utf8'))};`
  : '\nwindow.__FIXTURE__ = null;';

const standalone = page
  .replace('<link rel="stylesheet" href="../styles.css" />', `<style>\n${css}\n</style>`)
  .replace('<script src="../courses.js"></script>', `<script>\n${coursesJs}\n</script>`)
  .replace('<script src="../course-import.js"></script>', `<script>\n${importJs}\n</script>`)
  .replace('<script src="../timetable-render.js"></script>', `<script>\n${renderJs}\n${fixtureJs}\n</script>`)
  // 自动加载 fixture 并渲染
  .replace('</body>', `<script>
    if (window.__FIXTURE__) {
      document.getElementById('html').value = window.__FIXTURE__;
      document.getElementById('week').value = 3;
      document.getElementById('run').click();
    }
  </script></body>`);

const out = path.join(__dirname, 'timetable-preview.standalone.html');
fs.writeFileSync(out, standalone);
console.log(`已生成 ${out}（${standalone.length} chars）`);
