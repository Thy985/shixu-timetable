# Task Contract · mobile-add-router

## 0. Meta

```yaml
schema_version: 1
task_slug: mobile-add-router
approved_by: user（需求原文："这个项目右下角不是有一个加号吗？如果页面在今天的页面，点击加号是添加任务，在日程页面，点击加号是增加日程任务，在课表页面是增加课程，在记录页面增加记录。"）
```

## 1. 4W

```yaml
what_changes:
  files:
    - app.js     # setView 里按页面更新加号 aria-label/title；点击时按 view 分流
  rationale:
    - 原先 setView 里 `$('#mobile-add').hidden = ...` 从未生效：.mobile-add 的 display:grid 覆盖了 hidden 属性样式，
      所以加号在所有页面都显示且只打开任务弹层——正是用户观察到的现象
    - 分流逻辑放点击处单点判断，避免每个页面各自挂按钮
how_to_verify:
  tests:
    - node --test tests/*.test.js   # 63 pass
  manual_steps:
    - 今天/日程/清单页点加号 → 任务（日程页预填所选日期、标题为"新建日程"）
    - 课表页点加号 → 课程弹层，星期预填今天、节次预填第 1 节
    - 记录页点加号 → 滚动到记录输入框并聚焦
feedback_signals:
  success_metrics: [加号在各页语义与页面一致，无需先切页再找入口]
  failure_metrics: [课表页加号仍打开任务弹层；记录页加号无反应]
done_when:
  - node --test 全绿
  - 四个页面各点一次加号，落点正确
```

## 2. Phase Alignment

```yaml
phase: 移动端导航交互
in_roadmap: yes
adr_required: no
```

## 3. Risk

```yaml
risk_score: low
blast_radius: 仅移动端底部加号按钮的点击行为；桌面端不受影响
reversible: yes
```

## 4. Approvals

```yaml
approvals:
  - role: user
    status: approved
    note: 用户明确提出该交互需求
```
