# 拾序

中文、手机优先的日程与待办应用。零依赖、零后端，数据只存在设备本地。

同一份代码有两种形态：

- **网页 / PWA** —— 作为静态页面直接运行，可添加到手机主屏幕并离线使用
- **Android** —— 用 WebView 装载同一份网页，额外提供课表导入、系统级 AppFunctions 和桌面组件

## 功能

**今天** —— 新建、编辑、删除任务，设置日期、时间、分类、优先级和备注；一键完成或恢复；今日进度与计数；逾期任务单独成组。

**日程** —— 连续七天周视图，按周翻看、点选日期查看，可直接新增或编辑。

**课表** —— 从教务系统导入课程；点按网格空白格新增、点按课程卡片查看详情并编辑；按周次切换（支持单双周、多段周次）；搜索课程、教师或地点；导出 `.ics`。

**记录** —— 随手记一句话，自动带时间戳，支持搜索与「今天 / 昨天」筛选。

**桌面组件「拾序今日」** —— 在桌面查看今天要上的课和今天的待办。

**系统集成** —— Android 上通过 20 个 AppFunction 把任务、记录、课程开放给系统级 AI：

| 域 | 能力 |
|---|---|
| 任务 | 创建 / 完成 / 恢复 / 改期 / 顺延 / 删除 / 搜索 / 列出 / 今日汇总 / 本周安排 / 逾期 |
| 记录 | 新增 / 搜索 / 列出 / 删除 |
| 课程 | 今日课表 / 指定周课表 / 列出 / 新增 / 删除 |

**导入导出** —— 导入清单 JSON（合并而非覆盖）、导出清单 JSON、导出课表 `.ics`。Android 上还可以在应用内打开教务系统、登录后一键提取课表。

## 快速开始

### 网页版

不需要安装依赖，任意静态服务器即可：

```bash
python3 -m http.server 8080
```

打开 `http://localhost:8080`。手机访问时，让手机和电脑连同一网络，把 `localhost` 换成电脑的局域网 IP。通过 HTTPS 或 localhost 打开才能启用离线缓存和「添加到主屏幕」。

### Android

需要 JDK 17 和 Android SDK 37（`compileSdk 37` / `minSdk 36`）：

```bash
cd android
./gradlew :app:assembleDebug     # 产物在 android/app/build/outputs/apk/debug/
./gradlew :app:installDebug      # 安装到已连接的设备
```

构建前会自动把根目录的网页资源同步进 `assets/www`，不需要手动拷贝。

## 技术栈

- **前端** —— 原生 HTML / CSS / JavaScript，无框架、无构建步骤
- **离线** —— Service Worker + Web App Manifest
- **Android** —— Kotlin / Java + WebView + AppFunctions + AppWidget
- **测试** —— `node --test`，零依赖

## 目录结构

```
index.html            页面骨架（今天 / 日程 / 课表 / 记录）
app.js                应用主体：状态、视图切换、交互
courses.js            课程数据层
records.js            记录数据层
course-import.js      教务系统页面解析
timetable-render.js   课表网格渲染
widget-snapshot.js    桌面组件数据快照
styles.css            主样式
schedule.css          周视图样式
sw.js                 Service Worker
manifest.json         PWA 清单
sync-assets.js        网页资源 → Android
tests/                单元测试与 fixture
preview/              课表预览页与参考图
scripts/              开发辅助脚本
android/              Android 工程
```

## 开发

```bash
npm test          # 运行测试
npm run check     # 资源一致性 + 测试
npm run setup     # 克隆后执行一次，启用提交前检查
```

架构说明、资源同步机制与已知问题见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 数据与隐私

任务、记录和课程全部保存在设备本地，不上传服务器，也不需要账号。清除站点数据或卸载应用会同时清除本机数据。

## 许可

暂未添加 LICENSE。
