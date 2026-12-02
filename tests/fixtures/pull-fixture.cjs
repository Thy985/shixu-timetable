#!/usr/bin/env node
/**
 * 从真机拉取教务系统课表页 HTML 存为测试 fixture（一次性操作）。
 * 跑法：node tests/fixtures/pull-fixture.cjs
 * 前置：设备已连接（adb devices），且已在 App 内完成一次"提取课表"。
 * 之后解析器改动全部本地回归：node --test tests/course-import.test.js
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ADB = 'D:/Android/Sdk/platform-tools/adb.exe';
const PKG = 'com.shixu.todo';
const FIXTURE = path.join(__dirname, 'jwxt-page.html');

function adb(args) {
  return execFileSync(ADB, args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
}

// 设备连通性检查
const devices = adb(['devices']).trim().split('\n').filter(l => l.includes('device') && !l.includes('List'));
if (!devices.length) {
  console.error('没有已连接的设备。先连 USB 并授权调试。');
  process.exit(1);
}
console.log(`设备: ${devices[0].split('\t')[0]}`);

// CourseImportActivity 把 HTML dump 到内部目录 files/debug/page.html（run-as 可读）
const dumpPath = `/data/data/${PKG}/files/debug/page.html`;
let html;
try {
  html = adb(['shell', 'run-as', PKG, 'cat', dumpPath]);
} catch (err) {
  console.error(`读取失败：${err.message.split('\n')[0]}`);
  console.error('请先在 App 内完成一次"从教务系统导入课表"（会触发 dump）。');
  process.exit(1);
}

if (!html || html.length < 1000) {
  console.error('dump 为空或过小，请先在 App 内完成一次导入。');
  process.exit(1);
}

fs.writeFileSync(FIXTURE, html);
console.log(`已保存 fixture: ${FIXTURE} (${html.length} chars)`);
console.log('之后解析器改动本地回归：node --test tests/course-import.test.js');
