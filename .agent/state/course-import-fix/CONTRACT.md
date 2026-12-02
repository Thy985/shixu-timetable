# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261202-205908-contract
task_id: 1639d353
task_slug: course-import-fix
router_ref: FLOW.md (Minimal)
approved_by: pending (risk=low，按 Router 规则无需人工审批)
```

## 1. 4W (What / How / Feedback / Done)

对应方法论 §2 Step4 "TaskContract + 四问"：

```yaml
what_changes:
  files:
    - course-import.js          # 网格单元格叠放多课、多段周次、去重 key、expandCourseTasks/termWeekOf
    - app.js                    # syncCourseTasks 接线：启动/导入/手动增改/删除课程；墓碑 shixu.course-task-skip.v1
    - tests/course-import.test.js   # 叠放格、多段周次、逐日展开、termWeekOf
    - tests/course-fixture.test.js  # 真实教务页 fixture 18 门课 ground truth
    - index.html / sw.js        # 版本号 course-import.js?v=2, app.js?v=2.3, 缓存 shixu-pwa-v22
    - android/app/src/main/assets/www/*  # sync-assets.js 同步的内嵌副本
    - preview/timetable-preview.standalone.html  # build-preview.cjs 重建产物
  rationale:
    - 旧解析器每格只取第一个 .timetable_con，且周次只取第一段 → 叠放格里的课（形势与政策（三））和马原 4-16 周段丢失。
    - 旧 dedupe key 不含节次/周次 → 同课同天不同节次（马原 5-6 节与 9-10 节）被误合并。
    - 旧实现只在导入时给每门课生成"下一个该星期几"一条任务 → 今天/日程看不到本周其余课程。
    - 旧 rollRecurringTasks 会重写任务 id，与按日期展开的稳定 id 冲突 → 从启动路径移除。
how_to_verify:
  tests:
    - node --check course-import.js && node --check app.js
    - node --test tests/*.test.js        # 72 pass / 0 fail
    - node sync-assets.js --check        # All assets in sync
  manual_steps:
    - 课表页导入 tests/fixtures/jwxt-page.html → 18 门课全部出现，含周一 5-6/9-10 节马原与周二 9-10 节形势与政策（三）。
    - 切到"今天"/"日程" → 未来 14 天内对应日期的课程任务出现，备注含节次/教师/地点/周次。
    - 勾掉一条课程任务 → 重启应用后完成状态保留；删除一条课程任务 → 重启后不复活。
    - 重新导入课表 → 墓碑清空，新课表任务完整重建。
feedback_signals:
  success_metrics:
    - fixture 解析 18/18；今天/日程窗口内任务数与课程×日期一致。
    - 单双周课只在应出现的周出现（已知 termWeek 时）。
  failure_metrics:
    - 任一课程在课表页缺失 / 课程任务在窗口内缺失或复活已删任务。
done_when:
  - 72 个单测全绿，sync-assets --check 通过。
  - 真机/预览页导入后 18 门课与课程任务可见（人工确认）。
```

## 2. Phase Alignment

```yaml
phase: 课表导入修复（course-import-fix）
in_roadmap: yes
adr_required: no
adr_ref: none
```

## 3. Risk

```yaml
risk_score: low
blast_radius: 仅课程解析与课程→任务同步；任务数据结构未变，localStorage 新键可缺省
reversible: yes（git revert 单提交；新增 localStorage 键不影响旧版本读取）
```

## 4. Approvals

```yaml
approvals:
  - role: human-owner
    status: approved
    note: 用户在当前对话中提出缺陷并要求修复；风险 low，按 Router 规则免审批。
```
