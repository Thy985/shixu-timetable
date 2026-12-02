# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261202-221920-contract
task_id: 1639d353
task_slug: appfunction-course-detail
router_ref: FLOW.md (Minimal)
approved_by: pending (risk=low，按 Router 规则无需人工审批)
```

## 1. 4W (What / How / Feedback / Done)

```yaml
what_changes:
  files:
    - courses.js    # 新增 daypartLabel / periodRangeLabel / periodTimeMap / courseDisplay：
                    # 节次→"上午/下午/晚上 + 第X-Y节"、地点兜底"未标注"、一句话 scheduleLabel；
                    # 钟点时间只在课程自带或同列表同节次课程可提供时输出（不虚构学校作息表）
    - app.js        # toCourseSummary 附带 periodLabel/daypartLabel/timeLabel/locationLabel/scheduleLabel；
                    # 新增 toTaskSummary（含 note），任务类 5 个返回路径统一使用——
                    # 课程任务的节次/地点/周次在 note 里，旧返回丢掉了它
    - android/app/src/main/java/com/shixu/todo/TaskAppFunctionService.kt
                    # CourseSummary +5 字段（locationLabel/periodLabel/daypartLabel/timeLabel/scheduleLabel）；
                    # TaskSummary +note
    - android/app/src/main/java/com/shixu/todo/TaskBridge.kt
                    # parseCourseList / parseTaskList / parseTodaySummary 解析新增字段
    - tests/courses.test.js  # 4 个新用例：节次标签、网格课可读安排、自带时间优先、同节次借用与实践课兜底
    - index.html    # courses.js?v=3→4，app.js?v=2.5→2.6
    - sw.js         # CACHE v24→v25，CORE 版本号随 index.html
    - android/app/src/main/assets/www/*              # sync-assets.js 同步副本
    - preview/timetable-preview.standalone.html      # build-preview.cjs 重建
  rationale:
    - 用户报告：用工具查课程看不到"什么时候上课、在哪里上课"。
    - 根因：教务网格只给节次号（(1-2节)1-16周）与地点，parseGridTimetable 的 startTime/endTime 恒为空；
      CourseSummary 虽有这些字段，但传给系统级 AI 的是空字符串 + 裸整数节次，AI 无法翻译成时间。
    - 任务类返回（listTasks/getWeekSchedule/searchTasks/getOverdueTasks/getTodaySummary）的
      TaskSummary 没有 note：课程任务把"第X节 · 教师 · 地点 · 周次"写在 note 里，AI 同样看不到地点。
    - 不虚构各校作息表：钟点时间只在课程本身有、或同列表其他课程能为该节次提供真实时间时输出；
      其余给出"上午 第1-2节"这类学生可读的节次时段描述，地点缺失时明确"未标注"。
how_to_verify:
  tests:
    - node --check app.js courses.js
    - node --test tests/*.test.js        # 84 pass / 0 fail（新增 4 个用例）
    - node sync-assets.js --check        # All assets in sync
    - node preview/build-preview.cjs     # 210110 chars
    - ./gradlew :app:compileDebugKotlin  # exit 0；KSP $CourseSummaryFactory 含 5 个新字段
  manual_steps:
    - 浏览器实测 getTodayCourses / listCourses / getWeekTimetable：网格课返回
      "周一 上午 第1-2节 · 1-16周 · 西10-C125"；自带钟点课返回"周二 晚上 第9-10节 19:00-20:40"；
      实践课返回"未排上课时间 · 1-18周"且 locationLabel="未标注"。
    - 浏览器实测 listTasks / searchTasks / getWeekSchedule：课程任务带出 note（含节次与地点）。
feedback_signals:
  success_metrics:
    - 84 单测全绿；Kotlin 编译通过；课程/任务回调字段与 Kotlin 模型一致。
  failure_metrics:
    - 任一课程返回缺 scheduleLabel / locationLabel；任务返回缺 note；编译失败。
done_when:
  - 84 个单测全绿，sync-assets --check 通过，preview 重建成功，compileDebugKotlin exit 0。
  - 真机触发课程类 AppFunction，AI 能回答上课时间与地点（人工确认）。
```

## 2. Phase Alignment

```yaml
phase: AppFunctions 课程信息可读性（appfunction-course-detail）
in_roadmap: yes
adr_required: no
adr_ref: none
```

## 3. Risk

```yaml
risk_score: low
blast_radius: 仅新增返回字段（旧字段保留）与 JS 纯函数；不改 localStorage 键与数据结构，不改既有函数签名
reversible: yes（git revert 单提交；无持久化结构变更）
```

## 4. Approvals

```yaml
approvals:
  - role: human-owner
    status: approved
    note: 用户在当前对话中报告"用工具查看课程的时候不能查看到什么时候上课、在哪里上课"；risk=low，按 Router 规则免审批。
```
