# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261201-192740-contract
task_id: 1639d353
router_ref: router-(see STATE)
approved_by: <human-name | pending>
```

## 1. 4W (What / How / Feedback / Done)

对应方法论 §2 Step4 "TaskContract + 四问"：

```yaml
what_changes:
  files:
    - android/app/build.gradle (新增 kotlin-android 插件 + AppFunctions 依赖 + minSdk 35)
    - android/build.gradle (新增 kotlin 版本插件)
    - android/app/src/main/java/com/shixu/todo/TaskAppFunction.kt (新增，AppFunctions 工具注册)
    - android/app/src/main/java/com/shixu/todo/MainActivity.java (注册 AppFunction 提供者)
    - android/app/src/main/AndroidManifest.xml (可能需要声明 AppFunction provider)
    - agent.js (新增 window.ShixuAppFunctionBridge 桥接 JS 函数)
  rationale:
    - 暴露 5 个任务操作给 Android 系统级 AI
    - 通过 evaluateJavascript 桥接 localStorage 数据
how_to_verify:
  tests:
    - android 编译通过 (gradle assembleDebug)
    - AppFunction 注册后系统 Settings > AI 可发现拾序工具
    - agent.js 桥接函数在 WebView 内正常工作
  manual_steps:
    - Android 15+ 设备上安装 APK
    - 打开 Gemini，确认能发现拾序的任务工具
    - 通过 Gemini 执行"创建任务：明天开会"
    - 回到拾序 App 确认任务已创建
feedback_signals:
  success_metrics:
    - 系统 AI 能发现 ≥5 个拾序工具
    - 工具调用后 localStorage 数据正确更新
  failure_metrics:
    - AppFunction 注册失败
    - evaluateJavascript 桥接返回空/null
done_when:
  - Android 15+ 设备上 Gemini 能发现并成功调用拾序任务工具
  - APK 编译通过且现有功能不受影响
```

## 2. Phase Alignment

```yaml
phase: <phase 编号/名称 e.g. phase3.5>
in_roadmap: <yes | no | drift>
adr_required: <yes | no>
adr_ref: <id | none>
```

## 3. Risk

```yaml
risk_score: low
blast_radius: <一句话>
reversible: <yes | no | partial>
```

## 4. Approvals

```yaml
approvals:
  - role: <reviewer>
    status: <pending | approved | rejected>
    note: <一句话>
```
