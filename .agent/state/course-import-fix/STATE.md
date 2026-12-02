# Task State Manifest

> 任务/Phase 过程中所有结构化产出的索引。本文件由执行过程实时更新。
> CI、scripts、Evaluation 都从本文件读到 task 当前点，不去翻散文。

---

## 0. Meta

```yaml
schema_version: 1
task_id: 1639d353
task_slug: course-import-fix
status: verified-pending-commit
started_at: 2026-12-02T20:59:08.255834
last_checkpoint_at: 2026-12-02T21:30:00
```

## 1. Artifacts

```yaml
discovery:    .agent/state/course-import-fix/DISCOVERY.md
router:       .agent/state/course-import-fix/FLOW.md
contract:     .agent/state/course-import-fix/CONTRACT.md
checkpoints:  []          # 单次修复任务，无分阶段 checkpoint
results:      []          # 验证证据内联在 §3 Gates
evaluations:  []
logs:         []
```

## 2. Step Execution Status

每个 step 强制填，未执行 ≠ 遗漏，须写明 Skipped 理由：

```yaml
steps:
  - id: S1
    name: 识别项目规范
    status: Completed
    evidence: DISCOVERY.md
  - id: S2
    name: 加载上下文
    status: Completed
    evidence: course-import.js / app.js / courses.js / tests / fixtures 通读
  - id: S3
    name: 确认身份权限
    status: Completed
    reason_if_skipped: []
    evidence: FLOW.md G_permission=skipped（Router：low risk，仅改普通源码）
  - id: S4
    name: 建立任务契约
    status: Completed
    evidence: CONTRACT.md
  - id: S5
    name: 执行工程流程
    status: Completed
    evidence: 见 §3 G_ci；改动文件见 CONTRACT.md §1
  - id: S6
    name: 反馈经验
    status: Deferred
    reason_if_skipped: [等待提交后由用户验收再沉淀到项目记忆]
```

## 3. Gates Status

```yaml
gates:
  G_ci:
    status: passed
    evidence: >-
      node --check course-import.js && node --check app.js → exit 0;
      node --test tests/*.test.js → tests 71, pass 71, fail 0;
      node sync-assets.js --check → "All assets in sync", exit 0;
      node preview/build-preview.cjs → 202930 chars
  G_stop:
    status: passed
    evidence: 无删除文件/DB/生产配置/不可逆操作；未提交前改动可整体 checkout 回滚
  G_risk:
    status: skipped
    reason_if_skipped: [Router 判定 low risk，未要求独立风险评审]
  G_permission:
    status: skipped
    reason_if_skipped: [仅修改项目内普通源码，未触碰 Company/User 层共享环境]
  G_hitl:
    status: skipped
    reason_if_skipped: [risk=low，Router 未要求人工审批闸]
  G_understanding:
    status: passed
    evidence: DISCOVERY.md §1~§4 + 真实 fixture 解析结果（18 门课）
```

## 4. Checkpoints

```
- 2026-12-02T21:00 | 定位根因：单 con/单周次段/去重 key 缺节次/任务只在导入时生成一条 | 修解析器
- 2026-12-02T21:15 | 解析器 18/18 通过，expandCourseTasks 逐日展开单测通过 | 接线 app.js
- 2026-12-02T21:25 | syncCourseTasks 接入启动/导入/增改/删除；墓碑防复活 | 版本号+同步资源
- 2026-12-02T21:30 | 71 测试全绿，assets 同步，preview 重建 | 填契约/STATE 并提交
```

## 5. Rollback

```yaml
rollback:
  trigger: 导入后课程或课程任务出现缺失/重复/误复活
  steps:
    - git revert <本次提交 sha>
    - node sync-assets.js && node preview/build-preview.cjs
    - 可选：localStorage.removeItem('shixu.course-task-skip.v1') 清墓碑
  validated_at: 2026-12-02T21:30:00
```
