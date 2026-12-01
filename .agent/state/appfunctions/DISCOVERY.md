# S-1 Project Discovery

> 任何 Agent 进入任何代码库，必须先产出本文件，再进入 S-1 后续步骤。
> 这是把方法论 `Router / Adapter` 从散文层落地为 schema 的最小事实源。
> 后续路由决策（flow / gates / roles）以本文档为唯一事实源；本文档变更须留版本。

---

## 0. Meta

```yaml
schema_version: 1
discovery_id: 20261201-192740-1639d353
generated_by: onboard-command
generated_at: 2026-12-01T19:27:40
project: D:\Projects\Active\shixu-timetable
harness: claude-code
```

## 1. Repository Snapshot

```yaml
language_primary: java (Android) + javascript (PWA frontend)
framework: android-webview (WebView shell wrapping static PWA)
package_files:
  - android/app/build.gradle
  - android/build.gradle
entry_points:
  - index.html (PWA 入口)
  - agent.js (Agent 聊天引擎)
  - android/app/src/main/java/com/shixu/todo/MainActivity.java (Android 壳)
existing_agent_config: []
governing_protocol_present: no
harness_adapter_target: AGENTS.md
```

## 2. Layer Inference

```yaml
layers:
  - name: pwa-frontend
    path: *.js, *.html, *.css
    role: ui
  - name: agent-engine
    path: agent.js
    role: domain
  - name: android-shell
    path: android/app/src/main/java/com/shixu/todo/
    role: core
  - name: local-model-bridge
    path: android/app/src/main/java/com/shixu/todo/LocalModelBridge.java
    role: evidence
depends_on:
  - pwa-frontend depends on agent-engine
  - android-shell depends on pwa-frontend (WebView loads bundled assets)
test_dirs:
  - tests/
doc_dirs: []
adr_dirs: []
adr_count: 0
adr_latest: none
```

## 3. Governance Surface (现状盘点)

```yaml
documents_present:
  AGENTS_md: no
  CLAUDE_md: no (project-level, only global user-level exists)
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
production_repo: no
multi_collaborator: no
multi_agent: no
irreversible_resources: none
blast_radius:
  blast_radius_score: low
  rationale: 新增 Android 原生层文件，不改动现有 PWA 逻辑；minSdk 提升影响旧设备但不涉及数据迁移
baseline_risk: low
```

## 5. Adapter Decision

```yaml
adapter_decision:
  primary_passport: AGENTS.md
  secondary_passport: none
  write_strategy: render-from-core
  deletion_allowed: []
```

## 6. Open Questions

```yaml
questions:
  - id: Q1
    text: AppFunctions 需要 API 35+，用户已确认提升 minSdk 到 35，放弃 Android 7-14 设备
    blocking: no
    owner: human
  - id: Q2
    text: 数据桥接方式已确认为 evaluateJavascript 回调
    blocking: no
    owner: human
  - id: Q3
    text: 实现语言已确认为 Kotlin（新增文件），现有 Java 文件不动
    blocking: no
    owner: human
fallback_if_no_human:
  apply_minimal_flow: true
```

## 7. Provenance

```yaml
produced_by: /onboard
inputs:
  - select_flow.py output: Flow=Minimal, Risk=low
  - Manual project analysis: agent.js, MainActivity.java, build.gradle, AndroidManifest.xml
checksums:
  repo_top_level_sha256: pending
```
