# S-1 Project Discovery

> 任何 Agent 进入任何代码库，必须先产出本文件，再进入 S-1 后续步骤。
> 这是把方法论 `Router / Adapter` 从散文层落地为 schema 的最小事实源。
> 后续路由决策（flow / gates / roles）以本文档为唯一事实源；本文档变更须留版本。

---

## 0. Meta

```yaml
schema_version: 1
discovery_id: 20261202-075930-1639d353
generated_by: onboard-command
generated_at: 2026-12-02T07:59:30.044026
project: D:\Projects\Active\shixu-timetable
harness: claude-code
```

## 1. Repository Snapshot

```yaml
language_primary: javascript (纯静态网页) + java/kt (Android WebView shell)
framework: 无框架（原生 JS + Android WebView）
package_files:
  - android/app/build.gradle (Gradle 构建)
entry_points:
  - index.html (Web 入口)
  - android/app/src/main/java/com/shixu/todo/MainActivity.java (Android 入口)
existing_agent_config:
  - ./.agent/
governing_protocol_present: yes  # CLAUDE.md §11.0 Task Entry Protocol
harness_adapter_target: CLAUDE.md
```

## 2. Layer Inference

```yaml
layers:
  - name: web-core
    path: ./ (根目录 JS/CSS/HTML)
    role: ui + domain
  - name: records-module
    path: ./records.js
    role: domain
  - name: agent-module
    path: ./agent.js
    role: domain
  - name: android-shell
    path: android/app/src/main/java/com/shixu/todo/
    role: output (WebView 容器 + JS bridge)
depends_on: [web-core -> android-shell via JS bridge]
test_dirs:
  - ./tests
doc_dirs: []
adr_dirs: []
adr_count: 0
adr_latest: none
```

## 3. Governance Surface (现状盘点)

```yaml
documents_present:
  AGENTS_md: no
  CLAUDE_md: yes (用户全局 CLAUDE.md §11.0 强制 onboard)
  PERMISSION_matrix: none
  STOP_conditions: none
  ADR_set: 0
  phase_contracts: 0
  verification_reports: 0
  workbuddy_memory_days: 0
ci:
  surface: none
  workflows: []
  pre_commit_hook: no
  pre_push_hook: no
```

## 4. Risk Baseline

```yaml
production_repo: no  # 个人项目
multi_collaborator: no
multi_agent: no
irreversible_resources: []
blast_radius:
  blast_radius_score: medium  # 跨层修改：Android 原生层 + Web 层 + 教务系统网络请求
  rationale: 新增教务系统抓取入口，涉及 Android 原生层新增 Activity/网络层、Web 层新增导入通道、外部教务系统登录态与凭据处理
baseline_risk: medium
```

## 5. Adapter Decision

```yaml
adapter_decision:
  primary_passport: CLAUDE.md
  secondary_passport: AGENTS.md
  write_strategy: render-from-core
  deletion_allowed: []
```

## 6. Open Questions

```yaml
questions:
  - id: Q1
    text: 教务系统抓取是否需要支持用户手动登录（内嵌 WebView）还是直接复用系统 WebView Cookie？
    blocking: no
    owner: human
  - id: Q2
    text: 抓取到的课表数据是否需要长期缓存，还是导入后即转为本地任务？
    blocking: no
    owner: human
fallback_if_no_human:
  apply_minimal_flow: true
```

## 7. Provenance

```yaml
produced_by: /onboard
inputs:
  - select_flow.py 输出：Flow=Minimal, G_ci=required, G_stop=required
  - 参考项目 znjhahaha/zhengfang-apk 调研：8 种教务系统适配器 + AcademicParsing.kt 抓取逻辑
checksums:
  repo_top_level_sha256: pending
```

### Auto-filled Snapshot (from select_flow.py)
```yaml
  language_primary: unknown
  framework: unknown
  package_files:
    - 
  existing_agent_config:
    - ./.agent/
  harness: unknown
```
### Auto-filled Layers
```yaml
  ci:
    surface: none
    workflows: []
    pre_push_hook: no
  adr_dirs:
    - docs/ADR
  adr_count: 0
  adr_latest: none
```
### Auto-filled Governance Surface
```yaml
  AGENTS_md: no
  CLAUDE_md: no
  phase_contracts: 0
  verification_reports: 0
  ci:
    surface: none
```
### Auto-filled Risk
```yaml
  production_repo: no
  blast_radius_score: low
  baseline_risk: low
```
### Auto-filled Adapter
```yaml
  primary_passport: AGENTS.md
  secondary_passport: AGENTS.md
  write_strategy: render-from-core
```
