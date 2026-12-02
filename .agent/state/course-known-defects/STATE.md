# Task State Manifest

> 任务/Phase 过程中所有结构化产出的索引。本文件由执行过程实时更新。
> CI、scripts、Evaluation 都从本文件读到 task 当前点，不去翻散文。

---

## 0. Meta

```yaml
schema_version: 1
task_id: 1639d353
task_slug: course-known-defects
status: verified-pending-commit
started_at: 2026-12-02T21:24:09.265866
last_checkpoint_at: 2026-12-02T22:10:00
```

## 1. Artifacts

```yaml
discovery:    .agent/state/course-known-defects/DISCOVERY.md
router:       .agent/state/course-known-defects/FLOW.md
contract:     .agent/state/course-known-defects/CONTRACT.md
checkpoints:  []          # 单次修复任务，无分阶段 checkpoint
results:      []          # 验证证据内联在 §3 Gates
evaluations:  []
logs:         []
```

## 2. Step Execution Status

```yaml
steps:
  - id: S1
    name: 识别项目规范
    status: Completed
    evidence: DISCOVERY.md / FLOW.md（Minimal，G_ci + G_stop required）
  - id: S2
    name: 加载上下文
    status: Completed
    evidence: course-import.js / courses.js / timetable-render.js / app.js / index.html / sw.js / tests / fixtures 通读
  - id: S3
    name: 确认身份权限
    status: Completed
    evidence: FLOW.md G_permission=skipped（Router：low risk，仅改项目内普通源码）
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
      node --check app.js course-import.js courses.js timetable-render.js → exit 0;
      node --test tests/*.test.js → tests 79, pass 79, fail 0;
      node sync-assets.js --check → "All assets in sync", exit 0;
      node preview/build-preview.cjs → 206425 chars
  G_stop:
    status: passed
    evidence: 无删除文件/DB/生产配置/不可逆操作；提交前改动可整体 checkout 回滚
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
    evidence: 五缺陷根因逐条定位（见 CONTRACT.md §1 rationale），fixture 实测验证
```

## 4. Checkpoints

```
- 2026-12-02T21:40 | 根因定位：实践行是 td[colspan]；重叠只跟组首比；冲突不看周次；bridge 未定义；title 写 JSON | 逐条修
- 2026-12-02T21:55 | 五个修复落地，fixture 测试改为 18 网格 + 2 实践课程 | 补回归测试
- 2026-12-02T22:05 | 新增 6 项回归测试（传递重叠/周次相交/实践课程分段），79 全绿 | 版本号+同步
- 2026-12-02T22:10 | sw v23 + index.html 版本号，assets 同步，preview 重建 | 填契约/STATE 并提交
```

## 5. Rollback

```yaml
rollback:
  trigger: 实践课程缺失/重叠分组错误/单双周误报冲突/AppFunctions 报错/导出文案不符
  steps:
    - git revert <本次提交 sha>
    - node sync-assets.js && node preview/build-preview.cjs
    - 浏览器/WebView 强制刷新（sw 缓存版本回到 v22，旧缓存按 activate 清理）
  validated_at: 2026-12-02T22:10:00
```
