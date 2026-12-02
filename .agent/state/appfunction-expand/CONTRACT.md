# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261202-215600-contract
task_id: 1639d353
task_slug: appfunction-expand
router_ref: FLOW.md (Minimal)
approved_by: pending (risk=low，按 Router 规则无需人工审批)
```

## 1. 4W (What / How / Feedback / Done)

```yaml
what_changes:
  files:
    - courses.js              # 新增 weekTimetable(list, week)：按周次过滤的课表视图（排除未排节次课程），供 getWeekTimetable 用
    - app.js                  # ShixuAgentBridge 新增记录/课程读写（getRecords/addRecord/deleteRecord/getCourses/getTermWeek/addCourse/deleteCourse）；
                              # ShixuAppFunctionBridge 新增 10 个 AppFunction 方法 + toRecordSummary/toCourseSummary 摘要转换
    - android/app/src/main/java/com/shixu/todo/TaskAppFunctionService.kt
                              # 新增 10 个 @AppFunctionDeclaration + 4 个 @AppFunctionSerializable 模型（RecordResult/RecordSummary/CourseResult/CourseSummary）
    - android/app/src/main/java/com/shixu/todo/TaskBridge.kt
                              # 新增 10 个 suspend 桥接方法 + toRecordResult/toCourseResult/parseRecordList/parseCourseList
    - index.html              # courses.js?v=2→3，app.js?v=2.4→2.5
    - sw.js                   # CACHE v23→v24，CORE 版本号随 index.html
    - README.md               # AppFunctions 说明补记录/课程/逾期
    - android/app/src/main/assets/www/*                # sync-assets.js 同步副本
    - preview/timetable-preview.standalone.html        # build-preview.cjs 重建
  rationale:
    - 原先只暴露 10 个任务类 AppFunction，系统级 AI 无法读/写记录与课程，能力面窄。
    - 记录与课程都已有纯函数数据层（records.js / courses.js）与持久化入口（saveRecords/saveCourses），AppFunction 应复用同一条写入路径，避免绕过失败处理与渲染刷新。
    - 课程写入后必须调用 syncCourseTasks 重建课程任务，否则今天/日程看不到新加的课、删掉的课仍留在日程里。
    - getTodayCourses / getWeekTimetable 在学期周次未知（0）时不过滤周次，遵循"宁可多列也不丢课"原则（与 expandCourseTasks 一致）。
    - 删除类函数用关键词匹配并要求 ≥2 字符，命中多条时要求更精确——避免系统级 AI 凭模糊词误删。
how_to_verify:
  tests:
    - node --check app.js courses.js
    - node --test tests/*.test.js        # 80 pass / 0 fail
    - node sync-assets.js --check        # All assets in sync
    - node preview/build-preview.cjs     # 207225 chars
    - ./gradlew :app:compileDebugKotlin  # exit 0
  manual_steps:
    - 浏览器控制台调用 window.ShixuAppFunctionBridge 的 10 个新方法，确认回调 JSON 字段与 Kotlin 模型一致。
    - 新增课程后今天/日程出现对应课程任务；删除课程后对应任务一并消失。
    - 删除类函数：关键词 < 2 字符被拒；多条命中时返回"请更精确"。
    - KSP 生成的 $BaseTaskAppFunctionService_AppFunctionInventory.kt 列出 20 个函数。
feedback_signals:
  success_metrics:
    - KSP inventory 20 个函数；80 单测全绿；Kotlin 编译通过；浏览器冒烟 10 方法回调正常。
  failure_metrics:
    - 任一函数回调字段与 Kotlin 模型不匹配 / 新增课程不出现在日程 / 删除误伤多条 / 编译失败。
done_when:
  - 80 个单测全绿，sync-assets --check 通过，preview 重建成功，compileDebugKotlin exit 0。
  - 真机触发新增/查询/删除类 AppFunction 均正常（人工确认）。
```

## 2. Phase Alignment

```yaml
phase: AppFunctions 能力扩展（appfunction-expand）
in_roadmap: yes
adr_required: no
adr_ref: none
```

## 3. Risk

```yaml
risk_score: low
blast_radius: 仅新增 AppFunction 声明与 JS 桥接方法；不改既有 10 个函数签名、不改 localStorage 键与数据结构
reversible: yes（git revert 单提交；无新增持久化结构）
```

## 4. Approvals

```yaml
approvals:
  - role: human-owner
    status: approved
    note: 用户在当前对话中提出"开放更多 Appfunction"；风险 low，按 Router 规则免审批。
```
