# 开发说明

面向修改本仓库代码的人。使用说明见 [README.md](README.md)。

## 架构

网页版是唯一事实源，Android 外壳把它装进 WebView 运行。

```
根目录网页资源 ──sync-assets.js──▶ android/app/src/main/assets/www
                                            │
                                    MainActivity (WebView)
                                            │
                            TaskBridge / TaskAppFunctionService
                                            │
                              桌面组件 WidgetSnapshotStore
```

- `app.js` 持有全部状态与视图切换，数据写入 `localStorage`（key 前缀 `shixu.`）。
- `courses.js`、`records.js`、`widget-snapshot.js` 是纯函数数据层，不依赖 DOM，可直接单测。
- Android 侧不自己算业务数据。周次、单双周、课程完成状态都只在 Web 层有唯一口径，原生层只负责展示和转发。
- 原生与 Web 通过 `TaskBridge` 通信；系统级 AI 通过 `TaskAppFunctionService` 的 AppFunction 进入。

## 首次设置

克隆后执行一次，启用仓库内的 git 钩子：

```bash
npm run setup
```

它会设置 `core.hooksPath=.githooks`。这个配置是本地的，每台机器都需要执行一次。

## 资源同步

`android/app/src/main/assets/www` 是 `sync-assets.js` 的生成物，**不入库**，也不要直接在里面改代码。根目录才是唯一事实源。

- Gradle 的 `preBuild` 会自动执行 `node sync-assets.js`，首次构建时目录不存在会自动创建。
- 手动检查是否漂移：`npm run check` 或 `node sync-assets.js --check`（有差异时 exit 1）。
- `sync-assets.js` 的 `FILES` 决定了同步范围。`tests/sync-assets.test.js` 会从 `index.html` 和 `sw.js` 反推应有文件，漏加会直接测试失败，所以不用靠记忆维护。

改动网页后，如果希望老客户端尽快拿到新版本，需要同时更新：

- `sw.js` 里的 `CACHE` 版本号
- `index.html` 里各资源的 `?v=` 查询串

## 测试

```bash
npm test          # node --test
npm run check     # 资源一致性 + 测试
```

需要 Node 18+，无其他依赖。`tests/fixtures/` 存放教务系统页面的真实快照，`course-import.js` 的解析逻辑针对它做回归。

测试命令是裸 `node --test`，不写 glob：`node --test "tests/*.test.js"` 在 Node 18/20 上不会展开通配符，会直接报 `Could not find`，而 `node --test tests/` 在 22/24 上又找不到模块。裸命令是四个版本上唯一一致可用的写法。

提交前钩子（`.githooks/pre-commit`）会自动跑 `npm run check`。确认改动与测试无关时可 `git commit --no-verify` 跳过。

## 预览页

`preview/build-preview.cjs` 把样式和三个课程模块内联成单文件，便于在浏览器里查看课表渲染效果：

```bash
node preview/build-preview.cjs
```

## 已知问题

- **课表解析依赖教务系统页面结构**。页面改版会导致提取失败，解析逻辑集中在 `course-import.js`，改版后更新 `tests/fixtures/` 再跑测试。
- **课表导入是合并语义**。按「课程名 + 教师 + 地点」去重后并入现有课程，不会删除新课表里没有的旧课程；换学期需先在课表页删除旧课程。重新导入会清空「手动删除的课程任务」记录。
- **CI 不覆盖 Android 构建**。`.github/workflows/ci.yml` 只在 Node 20 / 24 上跑测试、资源清单检查和预览构建，编译 APK 需要 Android SDK，耗时也长，留给本地和发版时做。
- **桌面组件依赖 Web 层推送的快照**。超过 7 天没打开应用，组件会提示更新而不是显示陈旧数据。

## 提交

提交信息使用 `<type>: <description>` 格式，type 取 `feat` / `fix` / `refactor` / `docs` / `test` / `chore` / `perf` / `ci`。

不要提交 `android/app/build/`、`.backup/`、`.screenshots/`、`.agent/` 或任何含个人数据的导出文件——它们已在 `.gitignore` 中排除。
