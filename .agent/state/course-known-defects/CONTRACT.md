# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261202-212409-contract
task_id: 1639d353
task_slug: course-known-defects
router_ref: FLOW.md (Minimal)
approved_by: pending (risk=low，按 Router 规则无需人工审批)
```

## 1. 4W (What / How / Feedback / Done)

```yaml
what_changes:
  files:
    - course-import.js        # 新增 parsePracticeCourses / parsePracticeEntry：网格底部"实践课程"行按 ;/； 分段解析，空段跳过
    - courses.js              # 新增 weeksIntersect / findConflicts：冲突判定含周次集合相交
    - timetable-render.js     # groupOverlapCourses 改为按区间并集求连通分量（非只跟组首比）
    - app.js                  # ShixuAppFunctionBridge 内 const bridge 定义；删除课程任务记墓碑；validateCourseEntries 改用 findConflicts
    - index.html              # 课表导出按钮 title/aria-label 改为 ICS
    - sw.js                   # CACHE v22→v23，CORE 版本号随 index.html
    - tests/course-fixture.test.js  # 实践课程行断言（18 网格 + 2 实践）
    - tests/course-import.test.js   # parsePracticeEntry / parsePracticeCourses 单测
    - tests/courses.test.js         # weeksIntersect / findConflicts 单测
    - tests/timetable-render.test.js # 传递重叠（连通分量）回归
    - android/app/src/main/assets/www/*                # sync-assets.js 同步副本
    - preview/timetable-preview.standalone.html        # build-preview.cjs 重建
  rationale:
    - 实践课程行是 td[colspan] 而非 td.td_wrap，旧解析器整行丢弃 → 两门课程设计课在课表中缺失。
    - 重叠分组只跟组首比区间，A(1-2)/B(2-3)/C(3-4) 传递相交时 C 被漏在组外，同一时段出现两组各自"重叠"。
    - 冲突检测只看星期+节次，忽略周次 → 单双周分班同节次被误报为冲突。
    - ShixuAppFunctionBridge 内引用未定义的 bridge → 安卓 AppFunctions 调用即 ReferenceError。
    - 导出按钮 title 写"JSON"，实际处理器导出 ICS，文案误导。
how_to_verify:
  tests:
    - node --check app.js course-import.js courses.js timetable-render.js
    - node --test tests/*.test.js        # 79 pass / 0 fail
    - node sync-assets.js --check        # All assets in sync
    - node preview/build-preview.cjs
  manual_steps:
    - 课表页导入 tests/fixtures/jwxt-page.html → 网格 18 门 + "未排节次"里 2 门课程设计课（马鸣啸/于承敏，1-18周）。
    - 重叠课程（如周一 9-10 节计原 + 马原调课）只出现一张"N 门重叠 · 点按查看"卡片，点按可见组内全部课程。
    - 手动新增单周课与双周课同节次 → 导入预览不报冲突；全周课与任一同节次课报冲突。
    - 安卓端触发任意 AppFunction → 不再抛 bridge 未定义；删除课程任务后重启不复活。
    - 课表页"导出"按钮悬停提示为"导出课表为 ICS 日历文件"。
feedback_signals:
  success_metrics:
    - fixture 解析 18 网格 + 2 实践课程；79 单测全绿。
  failure_metrics:
    - 任一实践课程缺失 / 重叠组拆分错误 / 单双周误报冲突 / AppFunctions 抛错。
done_when:
  - 79 个单测全绿，sync-assets --check 通过，preview 重建成功。
  - 真机导入后实践课程可见、AppFunctions 正常（人工确认）。
```

## 2. Phase Alignment

```yaml
phase: 课表已知缺陷修复（course-known-defects）
in_roadmap: yes
adr_required: no
adr_ref: none
```

## 3. Risk

```yaml
risk_score: low
blast_radius: 课程解析/渲染/冲突判定与 AppFunctions 桥；数据结构与 localStorage 键不变
reversible: yes（git revert 单提交；无新增持久化结构）
```

## 4. Approvals

```yaml
approvals:
  - role: human-owner
    status: approved
    note: 用户在当前对话中逐条列出五个缺陷并要求修复；风险 low，按 Router 规则免审批。
```
