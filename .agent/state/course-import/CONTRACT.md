# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261202-075930-contract
task_id: 1639d353
router_ref: router-20261202-075930
approved_by: pending
```

## 1. 4W (What / How / Feedback / Done)

对应方法论 §2 Step4 "TaskContract + 四问"：

```yaml
what_changes:
  files:
    - android/app/src/main/java/com/shixu/todo/CourseImportActivity.kt (新增)
    - android/app/src/main/AndroidManifest.xml (注册 Activity)
    - android/app/src/main/res/layout/activity_course_import.xml (新增)
    - android/app/src/main/res/values/strings.xml (新增字符串)
    - index.html (新增导入入口按钮)
    - app.js (新增课程表导入解析逻辑)
    - styles.css (导入入口样式)
  rationale:
    - Android 层新增 CourseImportActivity：内嵌 WebView 加载教务系统课表页，用户手动登录后提取课表 HTML
    - Web 层新增解析通道：接收 Android bridge 传来的课表数据，解析为 Task 数组并合并导入
    - 参考项目 znjhahaha/zhengfang-apk 的 AcademicParsing.kt 模式：Jsoup 解析 HTML 表格提取课程信息

how_to_verify:
  tests:
    - ./tests/agent-regression.test.js (现有回归不破坏)
    - 新增 ./tests/course-import.test.js (课表解析逻辑单元测试)
  manual_steps:
    - Android 构建通过 (./gradlew assembleDebug)
    - 真机/模拟器打开 CourseImportActivity，登录教务系统，提取课表
    - 导入后 Web 层任务列表出现课程任务

feedback_signals:
  success_metrics:
    - 教务系统课表 HTML 被正确解析为 Task 数组
    - 导入后任务出现在清单中，分类为"学习"
    - 现有功能不受影响
  failure_metrics:
    - 解析失败或数据为空
    - 导入后任务列表无变化
    - 现有功能回归

done_when:
  - Android 构建通过
  - 课表解析逻辑有单元测试覆盖
  - 真机/模拟器手动验证导入流程可用
  - 现有回归测试通过
```

## 2. Phase Alignment

```yaml
phase: phase-1 (首个功能增量)
in_roadmap: yes
adr_required: no  # 方案已确定（用户选择方案 B）
adr_ref: none
```

## 3. Risk

```yaml
risk_score: medium
blast_radius: 跨层修改（Android 原生层新增 Activity/网络层 + Web 层新增导入通道），但纯增量、回退简单
reversible: yes
```

## 4. Approvals

```yaml
approvals:
  - role: human
    status: approved
    note: 2026-12-02 人工确认——内嵌 WebView 手动登录 + 通用 HTML 表格解析
```
