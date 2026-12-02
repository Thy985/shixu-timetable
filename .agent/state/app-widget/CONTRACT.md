# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261202-223701-contract
task_id: 1639d353
router_ref: router-(see STATE)
approved_by: user (2026-12-02 "下一步增加桌面组件功能" 为显式指令；Flow=Minimal，G_hitl=skipped)
```

## 1. 4W (What / How / Feedback / Done)

对应方法论 §2 Step4 "TaskContract + 四问"：

```yaml
what_changes:
  files:
    # Web 层（快照生产者）
    - widget-snapshot.js                # 新：把 courses/tasks 摊成 7 天快照
    - app.js                            # 改：saveTasks/saveCourses 后推送快照；初始化/回前台推送；currentTermWeek 抽出复用
    - index.html                        # 改：引入 widget-snapshot.js
    - sw.js                             # 改：CACHE 升 v26，CORE 收录新脚本
    - sync-assets.js                    # 改：FILES 收录 widget-snapshot.js；缺失时正常模式自动复制
    - tests/widget-snapshot.test.js     # 新：9 个快照单测
    # Android 层（快照消费者）
    - android/.../ShixuWidgetProvider.kt      # 新：AppWidgetProvider，渲染头部/空态/列表模板
    - android/.../WidgetRemoteViewsService.kt # 新：RemoteViewsFactory，铺课程行与待办行
    - android/.../WidgetSnapshotStore.kt      # 新：快照落盘（校验 + 临时文件 + rename）
    - android/.../MainActivity.java           # 改：注册 ShixuWidgetNative JS 桥，写快照并刷新组件
    - android/.../AndroidManifest.xml         # 改：注册 receiver 与 BIND_REMOTEVIEWS service
    - android/.../res/layout/widget_shixu.xml       # 新：组件根布局
    - android/.../res/layout/widget_row_course.xml  # 新：课程行
    - android/.../res/layout/widget_row_task.xml    # 新：待办行
    - android/.../res/xml/widget_shixu_info.xml     # 新：appwidget-provider 元数据
    - android/.../res/drawable/widget_{background,badge,dot}.xml # 新：圆角底/课程标记/待办圆点
    - android/.../res/values/{widget_colors,strings}.xml          # 新：色板与描述
  rationale:
    - 组件进程无 localStorage、不能跑 JS：唯一口径（周次、单双周、课程任务完成态）必须留在 Web 层，
      原生只消费结构化快照，避免两套排课逻辑漂移。
    - 快照覆盖 7 天：组件跨过午夜可由 updatePeriodMillis 自取"新的一天"，无需等 App 打开。
    - 上课时间复用 courseDisplay() 的 periodLabel/daypartLabel/timeLabel/locationLabel，
      不虚构作息表（教务课程只有节次号）。
how_to_verify:
  tests:
    - node --test tests/*.test.js          # 93 pass / 0 fail（含 9 个 widget-snapshot 用例）
    - node sync-assets.js --check          # All assets in sync
    - ./gradlew :app:assembleDebug         # BUILD SUCCESSFUL
  manual_steps:
    - 长按桌面 → 小部件 → 全部应用 → 拾序 → 添加「拾序今日 4x2」
    - 断言头部「今天 · 周三」、meta「第 13 周 · 2 节课」、两行课程带时段与地点
    - 点击组件 → 打开 MainActivity
    - App 内勾选课程 → 回桌面，组件该行出现 ✓ 且标题降对比度；取消勾选后复原
    - run-as com.shixu.todo cat files/widget-snapshot.json  → 快照内容正确
    - dumpsys appwidget | grep ShixuWidgetProvider          → 组件已注册
feedback_signals:
  success_metrics:
    - 组件首帧即显示当天课程，无需手动刷新
    - 完成态在 App 与组件间双向一致（≤1 次前台切换内）
    - 无数据时显示引导文案而非空白/陈旧数据
  failure_metrics:
    - 组件显示陈旧日期（快照超过 7 天未更新）
    - 组件行点击无响应
    - 组件进程崩溃 / RemoteViews 白名单违规导致布局降级
done_when:
  - 真机上组件能正确渲染今日课程与待办
  - 点击组件可进入 App
  - 完成态能从 App 同步到组件
  - 全部单测与资源同步检查通过
```

## 2. Phase Alignment

```yaml
phase: app-widget（AppFunctions 之后的桌面延伸）
in_roadmap: yes
adr_required: no
adr_ref: none
```

## 3. Risk

```yaml
risk_score: low
blast_radius: 仅新增组件相关文件 + app.js 中新增推送调用（try/catch 包裹，失败不影响 App 内功能）
reversible: yes
```

## 4. Approvals

```yaml
approvals:
  - role: user
    status: approved
    note: 2026-12-02 明确指令"下一步增加桌面组件功能"；Flow=Minimal，真机验收由 Agent 完成并附证据
```
