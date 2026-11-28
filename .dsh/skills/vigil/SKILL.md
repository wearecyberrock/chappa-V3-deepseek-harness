---
name: vigil
description: "Operate the Vigil AI SOC plugin in DeepSeek Harness: triage security findings, manage incident cases & kill chains, record evidence, IOCs, timelines, tasks, comments, and MITRE ATT&CK techniques, replay threat hunts, and queue human-approved containment actions across all 35 Vigil MCP tools."
whenToUse: "Use when the user asks to triage alerts or security findings, open or investigate a security incident case, map MITRE ATT&CK techniques or kill chains, track IOCs, evidence, or remediation tasks, review or replay threat hunts, escalate or close a SOC case, or propose a containment action (isolate host, block IP/domain, quarantine file, disable user) for human approval."
user-invocable: true
disable-model-invocation: false
---

# Vigil AI SOC in DeepSeek Harness

Use the **Vigil AI SOC plugin** (`@chappa/vigil`) to run defensive Blue-Team Security Operations Center workflows backed by Vigil's PostgreSQL SOC store and React console. In user-facing replies, refer to it as the **Vigil AI SOC plugin** rather than raw MCP plumbing.

## 1. Check and Load Tools

Tools are registered under the `mcp__vigil__*` namespace:

* If `mcp__vigil__load_tools` is in your tool list (`toolLoading: on-demand`), call it first with the exact tool names you need from the catalog below.
* If `mcp__vigil__*` tools are already directly in your tool list (`toolLoading: eager`), call them directly.
* If **no** `mcp__vigil__*` tools exist in the session, tell the user the plugin is not enabled in this profile yet and give them the one-command setup:
  * **Linux / macOS / WSL:** `./plugins/vigil/install.sh --profile desktop`
  * **Windows (PowerShell):** `.\plugins\vigil\install.ps1 -Profile desktop`
  * **DSH CLI bundle:** `dsh plugin --profile desktop add ./plugins/vigil`

## 2. Defensive SOC Operating Rules

1. **Human-in-the-loop containment:** Always propose active containment actions (`isolate_host`, `block_ip`, `block_domain`, `quarantine_file`, `disable_user`, `custom`) through `mcp__vigil__create_approval_action` with a calibrated `confidence` (`0.0`–`1.0`), concrete `reason`, and supporting `evidence`. **Never** call `mcp__vigil__approve_action` or `mcp__vigil__reject_action` unless the human user explicitly instructs you to approve or reject that exact `action_id` in the current turn.
2. **Audit-grade case hygiene:** Before escalating or closing an incident, record all confirmed IOCs (`add_case_ioc` / `bulk_add_iocs`), chain-of-custody evidence (`add_case_evidence`), MITRE ATT&CK IDs (`add_case_mitre_techniques`), chronological attack/response events (`add_case_timeline_entry`), and concrete remediation steps (`add_resolution_step`).
3. **Structured closure:** When closing a case with `mcp__vigil__close_case`, always choose a valid `closure_category` (`resolved`, `false_positive`, `duplicate`, `unable_to_resolve`) and populate `root_cause`, `lessons_learned`, `recommendations`, and `executive_summary` (or `false_positive_reason` for false positives).
4. **Cross-plugin correlation:** When `@chappa/gods-eye-view` is also enabled and an incident involves physical-cyber assets, subsea telecom cables, datacenters, or infrastructure context, correlate findings across both plugins and log the resulting intelligence on the Vigil case.

## 3. Complete Tool Catalog (35 Tools)

### Findings & Alert Triage (3)
* `mcp__vigil__list_findings` — page and filter findings by `severity`, `data_source`, `state` (`open`, `dismissed`, `resolved`), `cluster_id`, `min_anomaly_score`, `sort_by`, `sort_order`, `offset`, `limit`.
* `mcp__vigil__get_finding` — fetch complete finding details by `finding_id`.
* `mcp__vigil__dismiss_finding` — dismiss a noisy/benign finding with an explicit `reason`.

### Threat Hunts & MITRE ATT&CK Telemetry (3)
* `mcp__vigil__list_completed_hunts` — list completed threat-hunt projections in a `start`–`end` window.
* `mcp__vigil__replay_hunt` — inspect what the hunt lead did at a `step`, step range (`from_step`–`to_step`), or specific `decision_id` for a `run_id`.
* `mcp__vigil__get_technique_rollup` — roll up MITRE ATT&CK techniques by finding count and severity (`min_confidence`, `time_range`).

### Incident Cases & Kill Chains (9)
* `mcp__vigil__list_cases` — list cases filtered by `status`, `severity`, `priority`, `limit`.
* `mcp__vigil__get_case` — fetch a full case record by `case_id`.
* `mcp__vigil__create_case` — open a new incident case (`title`, `description`, `severity`, `priority`, `finding_ids`, `status`, `assignee`, `tags`).
* `mcp__vigil__update_case` — update `title`, `description`, `status`, `priority`, `assignee`, or append `add_note`.
* `mcp__vigil__create_case_from_killchain` — create a multi-stage kill-chain case linking `finding_ids` and structured `killchain_stages` (`stage`, `techniques`, `description`).
* `mcp__vigil__add_finding_to_case` / `mcp__vigil__remove_finding_from_case` / `mcp__vigil__bulk_add_findings_to_case` — attach or detach findings on a case.
* `mcp__vigil__link_related_cases` — connect cases as `duplicate`, `related`, `parent`, `child`, `blocks`, or `blocked_by`.

### Investigation Journal, Evidence, IOCs, Tasks & Collaboration (13)
* `mcp__vigil__add_case_activity` — append a structured investigation activity (`note`, `status_change`, `finding_added`, `action_taken`, `investigation_step`, `analysis`, `communication`).
* `mcp__vigil__add_case_timeline_entry` — record a timestamped event (`attack`, `detection`, `investigation`, `response`).
* `mcp__vigil__add_case_mitre_techniques` — attach ATT&CK technique IDs (e.g. `["T1078", "T1059.001"]`).
* `mcp__vigil__add_resolution_step` — document a remediation step (`description`, `action_taken`, `result`).
* `mcp__vigil__add_case_evidence` — record chain-of-custody artifacts (`file`, `log`, `network_capture`, `memory_dump`, `screenshot`).
* `mcp__vigil__add_case_ioc` / `mcp__vigil__bulk_add_iocs` / `mcp__vigil__get_case_iocs` — track and query Indicators of Compromise (`ip`, `domain`, `hash`, `url`, `email`, `file_name`) with `threat_level`, `confidence`, `source`, `tags`, `context`.
* `mcp__vigil__add_case_task` / `mcp__vigil__update_case_task` / `mcp__vigil__get_case_tasks` — assign and track investigation checklist tasks (`pending`, `in_progress`, `completed`, `cancelled`).
* `mcp__vigil__add_case_comment` / `mcp__vigil__get_case_comments` — post and read threaded analyst discussions.

### Escalation & Closure (2)
* `mcp__vigil__escalate_case` — escalate a case to a higher tier or team (`escalated_to`, `reason`, `urgency_level`).
* `mcp__vigil__close_case` — close a case with structured closure metadata and lessons learned.

### Human-Approved Containment Queue (5)
* `mcp__vigil__create_approval_action` — stage a containment action for human review (`isolate_host`, `block_ip`, `block_domain`, `quarantine_file`, `disable_user`, `custom`).
* `mcp__vigil__list_approval_actions` — list queued actions filtered by `status` (`pending`, `approved`, `rejected`, `executed`, `failed`) or `action_type`.
* `mcp__vigil__get_approval_action` — inspect one approval action by `action_id`.
* `mcp__vigil__approve_action` / `mcp__vigil__reject_action` — only call on explicit human approval/rejection of a specific `action_id`.

## 4. Standard Investigation Playbook

1. **Triage:** Call `list_findings(state="open")` and `get_technique_rollup()` to prioritize high-severity or multi-stage activity, then inspect key alerts with `get_finding`.
2. **Scope & Open Case:** Check `list_cases()` for an existing campaign; otherwise open one via `create_case` (or `create_case_from_killchain` for multi-stage intrusions) and attach related alerts via `bulk_add_findings_to_case`.
3. **Document:** Log IOCs (`bulk_add_iocs`), ATT&CK techniques (`add_case_mitre_techniques`), timeline events (`add_case_timeline_entry`), evidence (`add_case_evidence`), and follow-up tasks (`add_case_task`).
4. **Propose Containment:** Stage host isolation, IP/domain blocks, file quarantine, or user disablement via `create_approval_action`, and present the `action_id` and evidence clearly to the operator.
5. **Remediate & Close:** Record remediation actions with `add_resolution_step`, then escalate (`escalate_case`) or close (`close_case`) with root cause and executive summary.

## 5. Console & Runtime Notes

* In local mode, the launcher shares PostgreSQL with the live Vigil AI SOC Console (`http://127.0.0.1:6987` by default, or `http://127.0.0.1:16987` when reusing Chappa V2), so every case, IOC, and approval action appears immediately in the browser UI.
* Never ask users to paste database passwords, SIEM API tokens, or LLM keys into chat; direct them to Vigil Settings or `plugins/vigil/app/.env`.
