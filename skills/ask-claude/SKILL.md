---
name: ask-claude
description: >-
  Consult Antigravity's Claude (Sonnet/Opus) as a strict single-turn, zero-tool
  second-opinion consultant from within any workspace conversation. Use when the
  user asks to consult Claude/Opus/Sonnet ("问一下 opus/sonnet/claude", "叫 claude
  红队/审计/评审/设计/排障", "ask claude/opus", "second opinion from claude")
  without letting Claude burn quota on multi-turn tool loops.
---

# Ask Claude (One-Shot Single-Turn Mode)

Use this skill when the main agent wants an **independent, strict single-turn, text-only consultation** from Claude (Sonnet or Opus) and bring its analysis back into the current conversation.

A companion `hooks.json` guard (`PreInvocation` + `PreToolUse`) enforces a **physical 1-turn hard cap** ONLY on conversations launched by this plugin:
- **Turn 1**: injects single-turn + anti-anchoring + anti-nitpicking constraints.
- **Any tool call**: hard-denied (`decision: "deny"`).
- **Any 2nd LLM invocation**: hard-terminated (`terminationBehavior: "terminate"`) before calling the API.

## Workflow

### 1. Gather & Distill Context First (Main Agent)
- Read the relevant files, diffs, logs, metrics, or drafts yourself.
- Do **not** expect Claude to read files — it runs without workspace attachment and with all tools blocked to keep input tokens lean.

### 2. Write a Neutral, Debiased Brief (`Neutral Brief Protocol`)
Save a self-contained UTF-8 Markdown brief to a scratch file (e.g., `<Artifact Directory>/scratch/claude_brief.md` or `tmp/claude_brief.md`).

To prevent **anchoring bias** and **sycophancy** from leaking through the main agent:
- **Separate facts from opinions using XML tags** (Claude parses XML boundaries reliably):
  ```markdown
  <objective_context>
  Raw code snippets, diffs, logs, metrics, constraints, and goals.
  Include counter-evidence or known trade-offs honestly; never omit inconvenient facts.
  </objective_context>

  <question>
  Neutral, non-leading questions for Claude to answer.
  </question>

  <main_agent_draft>
  (Optional — omit for a true blind review. If you need Claude to critique your own plan,
  place it here at the bottom so it does not anchor Claude's reading of the facts.)
  </main_agent_draft>
  ```
- **No leading prompts**: Ask *"Evaluate the trade-offs of A vs B under constraints X"* instead of *"Confirm that A is better than B"*.

### 3. Run the Single-Turn Runner
Works identically in PowerShell, bash, and zsh (if the plugin is installed in a non-default directory, use the path from the plugin's `rules/AGENTS.md` header):

```bash
node "$HOME/.gemini/config/plugins/ask-claude/scripts/ask-claude.mjs" --model sonnet-medium --role consult --prompt-file "<absolute-path-to-brief.md>"
```

#### Choose `--role` (Task Mode)
| `--role` | When to Use | What Claude Returns |
| :--- | :--- | :--- |
| `consult` *(default)* | General questions, trade-off checks, quick second opinions | Direct verdict first, key reasoning, and boundary conditions |
| `review` | Code, PR diff, paper, or spec review | Findings tiered as `[Blocker]`, `[Major]`, `[Minor]` — explicitly allowed to say *"Viable / No blocking issues"* |
| `redteam` | High-stakes stress testing, assumption & security audits | Substantive flaws only, each with a concrete failure scenario/counterexample and actionable fix |
| `design` | Architecture, algorithm, or experiment design | 2–3 options with trade-off comparison, clear top recommendation, and phased steps |
| `debug` | Tricky bugs or failures from logs/stack traces | Ranked Top-3 root-cause hypotheses + a minimal verification checklist for the main agent to run |

#### Choose `--model` (Reasoning & Cost Tier)
- **Light / Quick**: `sonnet-low`, `sonnet-medium` *(default)*
- **Deep Review / Design**: `sonnet-high`, `opus-medium`
- **High-Stakes Audits / Hard Problems**: `opus-high`, `opus-max`
- Or pass any explicit model ID supported by your Antigravity version (env overrides `ASK_CLAUDE_SONNET_PREFIX` / `ASK_CLAUDE_OPUS_PREFIX` are also supported).

#### Other Useful Flags
- `--timeout 240` (seconds; set `NotificationTimeoutSeconds` on `run_command` accordingly)
- `--cleanup archive | delete | keep` (default: `archive` to keep the sidebar clean)
- `--json` (structured JSON output)

### 4. Transparent Synthesis
- Present Claude's analysis clearly, distinguishing **Claude's independent verdict** from **your own judgment**.
- If Claude disagrees with your earlier plan or assumption, surface the disagreement explicitly rather than smoothing it over, and let the user decide.
