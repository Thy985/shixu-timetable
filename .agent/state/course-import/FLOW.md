# Router Output · Adaptive Workflow Selection

> 本文件由 Router（`select_flow.py` 或 `select_flow.md` 引导的人工决策）产出，
> 是 Discovery 之后唯一权威的 flow / gates / roles 决策。
> Execution Layer（Agent / 人类）必须按本文件执行；偏离须显式记录在 `task-state/checkpoint.md`。

---

## 0. Meta

```yaml
schema_version: 1
router_id: 20261202-075930-router
based_on_discovery: 20261202-075930-1639d353
decided_by: ai (Discovery §4 Risk 升级后人工确认)
decided_at: 2026-12-02T08:05:00
```

## 1. Flow Selection

方法论 §3 表格的强制结构体版：

```yaml
flow:
  name: Minimal
  rationale: 个人项目、单人开发、无 CI，但跨层修改（Android 原生 + Web）且涉及外部网络抓取，Risk=medium 需 HITL 审批
  skill_pipeline:
    - 编码前四问与PR自检.md
gates:
  G_ci: required          # 构建验证 + 回归测试
  G_stop: required       # 完成后检查
  G_risk: required       # Risk=medium，需人工审批 CONTRACT
  G_permission: skipped  # 项目自主权限，无 Company 级操作
  G_hitl: required       # 涉及教务系统凭据/登录，需人工确认方案
  G_understanding: passed  # Discovery §1~§3 已完成
roles:
  - Developer
execution_status_model:
  enforced: true
  values: [Completed, Skipped, Deferred, Escalated]
  skipped_requires_reason: true
```

## 2. Task Contract (Sync)

Router 选路完成后立即同步生成 TaskContract 见 `templates/task-state/CONTRACT.template.md`。
本节只放 cross-reference：

```yaml
contract_ref: .agent/state/course-import/CONTRACT.md
```

## 3. Risk & Rollback Pre-flight

```yaml
risk_score: medium
risk_signals:
  - blast_radius_score=medium  # 跨层：Android 原生层新增 Activity/网络层 + Web 层新增导入通道
  - production_repo=no
  - adr_count=0
  - external_network_requests=yes  # 教务系统 HTTP 请求
rollback_plan:
  steps:
    - git revert 提交
    - 移除新增 Android Activity / Manifest 注册
    - 移除 Web 层新增导入入口
  cost: low  # 纯新增文件，回退简单
```

## 4. Escalation Triggers

```yaml
triggers:
  - condition: same_task_failures > 5
    escalate_to: human
  - condition: scope_drift == true
    escalate_to: human
  - condition: requires_new_adr == true
    escalate_to: human
```
