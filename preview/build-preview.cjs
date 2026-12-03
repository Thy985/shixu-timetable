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

/**
 * 单次替换：找不到原文就报错。
 * 源页面改一个属性、资源换一个路径，replace 会静默失败并产出缺样式/缺脚本的坏页面——
 * 这种失败在浏览器里只表现为「页面有点怪」，很难追到构建脚本，所以这里必须硬失败。
 */
function replaceOnce(html, needle, replacement, label) {
  if (!html.includes(needle)) {
    throw new Error(`build-preview: 在 timetable-preview.html 中找不到「${label}」的插入点\n  期望片段: ${needle}`);
  }
  return html.replace(needle, replacement);
}

let standalone = page;
standalone = replaceOnce(standalone, '<link rel="stylesheet" href="../styles.css" />', `<style>\n${css}\n</style>`, 'styles.css');
standalone = replaceOnce(standalone, '<script src="../courses.js"></script>', `<script>\n${coursesJs}\n</script>`, 'courses.js');
standalone = replaceOnce(standalone, '<script src="../course-import.js"></script>', `<script>\n${importJs}\n</script>`, 'course-import.js');
standalone = replaceOnce(standalone, '<script src="../timetable-render.js"></script>', `<script>\n${renderJs}\n${fixtureJs}\n</script>`, 'timetable-render.js');
// 自动加载 fixture 并渲染
standalone = replaceOnce(standalone, '</body>', `<script>
    if (window.__FIXTURE__) {
      document.getElementById('html').value = window.__FIXTURE__;
      document.getElementById('week').value = 3;
      document.getElementById('run').click();
    }
  </script></body>`, '</body>');

// 兜底：内联完成后不应再有指向源文件的相对引用，否则说明还有遗漏的插入点。
const leftover = standalone.match(/(?:src|href)="\.\.\/(?:styles|schedule|courses|course-import|timetable-render)\.(?:css|js)"/);
if (leftover) {
  throw new Error(`build-preview: 生成物里仍有未内联的资源引用: ${leftover[0]}`);
}

const out = path.join(__dirname, 'timetable-preview.standalone.html');
fs.writeFileSync(out, standalone);
console.log(`已生成 ${out}（${standalone.length} chars）`);
