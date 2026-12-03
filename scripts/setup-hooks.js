#!/usr/bin/env node
/**
 * 让 git 使用仓库内的 .githooks/。
 *
 * core.hooksPath 是本地配置，不会随克隆分发——每台机器都要执行一次。
 * 之所以用 .githooks/ 而不是 .git/hooks/：后者不随仓库分发，同事克隆后就没有钩子了。
 */
const { execFileSync } = require('node:child_process');

try {
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'inherit' });
  console.log('✓ 已启用 .githooks/（提交前会自动跑测试与资源检查）');
  console.log('  跳过单次检查：git commit --no-verify');
} catch (error) {
  console.error('启用失败：确认当前目录是 git 仓库，且 git 在 PATH 中。');
  process.exit(1);
}
