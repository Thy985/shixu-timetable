# Task State Manifest

> 任务/Phase 过程中所有结构化产出的索引。本文件由执行过程实时更新。
> CI、scripts、Evaluation 都从本文件读到 task 当前点，不去翻散文。

---

## 0. Meta

```yaml
schema_version: 1
task_id: 1639d353
task_slug: appfunction-expand
status: verified-pending-commit
started_at: 2026-12-02T21:56:00.774180
last_checkpoint_at: 2026-12-02T22:30:00
```

## 1. Artifacts

```yaml
discovery:    .agent/state/appfunction-expand/DISCOVERY.md
router:       .agent/state/appfunction-expand/FLOW.md
contract:     .agent/state/appfunction-expand/CONTRACT.md
checkpoints:  []          # 单次扩展任务，无分阶段 checkpoint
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
    evidence: TaskAppFunctionService.kt / TaskBridge.kt / app.js（ShixuAgentBridge、ShixuAppFunctionBridge）/ courses.js / records.js / course-import.js 通读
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
      node --check app.js courses.js → exit 0;
      node --test tests/*.test.js → tests 80, pass 80, fail 0;
      node sync-assets.js --check → "All assets in sync", exit 0;
      node preview/build-preview.cjs → 207225 chars;
      ./gradlew :app:compileDebugKotlin → exit 0;
      KSP inventory 列出 20 个函数（原 10 + 新 10）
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
    evidence: 既有 10 函数 + 桥接两层（ShixuAgentBridge 数据层 / ShixuAppFunctionBridge RPC 层）逐段核对；KSP 生成物确认注册面
```

## 4. Checkpoints

```
- 2026-12-02T22:00 | 读通现有 10 函数 + 两层桥接，确定新增面（记录/课程/逾期） | 实现
- 2026-12-02T22:15 | 10 个函数四文件落地（courses.js/app.js/Kotlin service/bridge） | 验证
- 2026-12-02T22:20 | 80 单测绿、Kotlin 编译 0、KSP inventory 20 函数 | 浏览器冒烟
- 2026-12-02T22:28 | 浏览器实测 10 方法回调正常，边界（空/短词/歧义/周次钳制）符合预期 | 版本号+同步+文档+提交
```

## 5. Rollback

```yaml
rollback:
  trigger: 新增 AppFunction 回调异常 / 课程写入后日程不同步 / 删除误伤 / 编译失败
  steps:
    - git revert <本次提交 sha>
    - node sync-assets.js && node preview/build-preview.cjs
    - 安卓重新构建安装；WebView 强制刷新（sw 缓存版本回到 v23，旧缓存按 activate 清理）
  validated_at: 2026-12-02T22:30:00
```
