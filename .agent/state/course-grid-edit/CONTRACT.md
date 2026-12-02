# Task Contract (S-spec Sync)

> 由 Router 同步触发生成；Human-in-the-Loop ≥medium 必须审批。
> 本文件是 Execution Layer 与 Verification Report 之间的法律合同。

---

## 0. Meta

```yaml
schema_version: 1
contract_id: 20261202-202727-contract
task_id: 1639d353
task_slug: course-grid-edit
router_ref: router-(see STATE)
approved_by: user (需求原文："增加课程可不可以直接编辑网格块？")
```

## 1. 4W (What / How / Feedback / Done)

```yaml
what_changes:
  files:
    - timetable-render.js      # 新增 deps.gridEditing：空白格命中区 + MIN_GRID_PERIODS=12
    - index.html               # 课程编辑弹层 + 网格提示行 + 脚本版本号
    - app.js                   # 弹层开关/保存、空白格点按、详情页「编辑课程」、周日标签修复
    - styles.css               # .course-slot / .course-edit-hint / 详情页双按钮 / 手机适配
    - tests/timetable-render.test.js  # 5 条空白格渲染单测
    - sw.js                    # 缓存版本 v19 → v20
  rationale:
    - 空白格命中区放在纯渲染模块里（opt-in deps 标志），预览页/只读视图行为不变，可被 node 单测覆盖
    - 命中区先于卡片渲染，卡片后绘制自然叠在上层，重叠课程格不会被误判为空白
    - 新增/编辑共用一个弹层：编辑时保留 id 与 importedAt，避免破坏删除/关联身份
    - 可编辑模式强制至少 12 行，否则"只有前两节有课"时无空白格可点
how_to_verify:
  tests:
    - node --test tests/*.test.js   # 63 pass / 0 fail
  manual_steps:
    - 课表页点按空白格 → 弹层预填星期与节次 → 保存后网格出现课程
    - 点按课程卡片 → 详情 → 「编辑课程」→ 修改后保存，位置/内容同步更新
    - 搜索框有内容时空白格不出现（避免与筛选结果混淆）
    - 空课表也铺出 12 行可点按网格
feedback_signals:
  success_metrics:
    - 无需进入导入流程即可手工补课；单次新增 ≤ 3 次交互
  failure_metrics:
    - 空白格与已占格错位；编辑后课程 id 变化导致详情/删除失效
done_when:
  - node --test 全绿（63/63）
  - node sync-assets.js --check 无漂移
  - 真机点按空白格可新增、详情页可编辑
```

## 2. Phase Alignment

```yaml
phase: 课表手工编辑（feature/appfunctions 分支）
in_roadmap: yes
adr_required: no
adr_ref: none
```

## 3. Risk

```yaml
risk_score: low
blast_radius: 仅课表页渲染与本地课程数据；导入路径与任务清单不受影响
reversible: yes
```

## 4. Approvals

```yaml
approvals:
  - role: user
    status: approved
    note: 用户在对话中直接提出该需求并要求实现
```
