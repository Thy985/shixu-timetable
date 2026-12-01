# Task State Manifest

> 任务/Phase 过程中所有结构化产出的索引。本文件由执行过程实时更新。
> CI、scripts、Evaluation 都从本文件读到 task 当前点，不去翻散文。

---

## 0. Meta

```yaml
schema_version: 1
task_id: 1639d353
status: completed
started_at: 2026-12-01T19:27:40.082262
last_checkpoint_at: 2026-12-01T19:27:40.082262
```

## 1. Artifacts

```yaml
discovery:    D:\Projects\Active\shixu-timetable\.agent\state\appfunctions\DISCOVERY.md            # 必填
router:       D:\Projects\Active\shixu-timetable\.agent\state\appfunctions\FLOW.md               # 必填
contract:     D:\Projects\Active\shixu-timetable\.agent\state\appfunctions\CONTRACT.md             # 必填
checkpoints:  <list of paths>
results:      <list of paths>
evaluations:  <list of paths>
logs:         <list of paths>
```

## 2. Step Execution Status

每个 step 强制填，未执行 ≠ 遗漏，须写明 Skipped 理由：

```yaml
steps:
  - id: S1
    name: 识别项目规范
    status: Completed
    reason_if_skipped: []
    evidence: DISCOVERY.md §1-§2
  - id: S2
    name: 加载上下文
    status: Completed
    reason_if_skipped: []
    evidence: agent.js, MainActivity.java, build.gradle, AndroidManifest.xml
  - id: S3
    name: 确认身份权限
    status: Completed
    reason_if_skipped: []
    evidence: Risk=low, 无敏感数据操作
  - id: S4
    name: 建立任务契约
    status: Completed
    reason_if_skipped: []
    evidence: CONTRACT.md
  - id: S5
    name: 执行工程流程
    status: Completed
    reason_if_skipped: []
    evidence: APK 构建成功 + 77/77 JS 测试通过 + AppFunctions schema 验证
  - id: S6
    name: 反馈经验
    status: Completed
    reason_if_skipped: []
    evidence: agent.js→assets 同步流程已修正；桥接回调入口名不一致已修复并回归
```

## 3. Gates Status

```yaml
gates:
  G_ci:
    status: passed
    evidence: ./gradlew :app:assembleDebug → BUILD SUCCESSFUL (app-debug.apk 9.6MB)；node --test "tests/*.test.js" → 77 pass / 0 fail
  G_stop:
    status: passed
    evidence: 实现完成，构建与测试均绿
  G_risk:
    status: passed
    evidence: Risk=low 已确认；LiteRT-LM 暂时移除（用户决策），git 历史可恢复
  G_permission:
    status: passed
    evidence: 无敏感操作；仅 git push feature 分支（用户授权）
  G_hitl:
    status: passed
    evidence: minSdk 36 / 移除 LiteRT-LM / git push 均由用户显式决策
  G_understanding:
    status: passed
    evidence: DISCOVERY.md §1-§5 基于实际代码扫描产出
```

## 4. Checkpoints

按 STATE_TEMPLATE 周期生成 checkpoint：

```
- <iso-time> | <一句话状态> | <下一步>
```

## 5. Rollback

```yaml
rollback:
  trigger: <condition>
  steps: [...]
  validated_at: <iso>
```
