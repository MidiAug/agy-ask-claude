---
name: ask-claude
description: >-
  Consults Antigravity's Claude (Sonnet/Opus) as a strict single-turn, zero-tool
  second-opinion consultant from within any workspace conversation. Use when the
  user asks to consult Claude/Opus/Sonnet ("问一下 opus/sonnet/claude", "叫 claude
  红队/审计/评审/设计/排障", "ask claude/opus", "second opinion from claude")
  without burning Claude quota on multi-turn tool loops.
---

# Ask Claude (One-Shot Single-Turn Mode)

Invoke Claude (Sonnet or Opus) for an **independent, single-turn, text-only consultation** and bring its verdict back into the main thread.

A companion `hooks.json` guard (`PreInvocation` + `PreToolUse`) enforces a **physical 1-turn hard cap** ONLY on conversations launched by this plugin:
- **Turn 1**: injects single-turn + anti-anchoring + permission-to-approve + anti-hallucination constraints.
- **Any tool call**: hard-denied (`decision: "deny"`).
- **Any 2nd LLM invocation**: hard-terminated (`terminationBehavior: "terminate"`) before calling the API.

## Workflow

### 1. Gather & Distill Context First (Main Agent)
- Read relevant files, diffs, logs, metrics, or drafts yourself (Gemini / main agent handles broad context ingestion).
- Keep the brief lean and focused. The runner enforces a default **`--max-chars 24000`** (~6k–8k tokens) budget guard so oversized dumps do not accidentally burn Claude quota (override only intentionally via `--force` or `--max-chars`).

### 2. Write a Neutral, Debiased Brief (`Neutral Brief Protocol`)
Save a self-contained UTF-8 Markdown brief to a scratch file (e.g., `<Artifact Directory>/scratch/claude_brief.md` or `.tmp/claude_brief.md`).

To prevent **anchoring bias** and **sycophancy**:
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
- Avoid leading questions (ask *"Evaluate trade-offs of A vs B under X"*, not *"Confirm A is better"*).

### 3. Run the Single-Turn Runner
Cross-platform (PowerShell / bash / zsh). If installed in a non-default path, derive the script path from the plugin's `rules/AGENTS.md` header:

```bash
node "$HOME/.gemini/config/plugins/ask-claude/scripts/ask-claude.mjs" --model sonnet-medium --role consult --prompt-file "<absolute-path-to-brief.md>"
```

#### Choose `--role` (Task Mode)
| `--role` | When to Use | Output Contract |
| :--- | :--- | :--- |
| `consult` *(default)* | General questions, trade-off checks, quick second opinions | Direct verdict first, key reasoning, and boundary conditions |
| `review` | Code, PR diff, paper, or spec review | Tiered as `[Blocker]`, `[Major]`, `[Minor]` — explicitly allowed to say *"Viable / No blocking issues"* |
| `redteam` | High-stakes stress testing, assumption & security audits | Substantive flaws only, each with a concrete failure scenario/counterexample and actionable fix |
| `design` | Architecture, algorithm, or experiment design | 2–3 options with trade-off comparison, clear top recommendation, and phased steps |
| `debug` | Tricky bugs or failures from logs/stack traces | Ranked Top-3 root-cause hypotheses + minimal verification checklist for the main agent |

#### Choose `--model` (Reasoning & Cost Tier)
- **Light / Quick**: `sonnet-low`, `sonnet-medium` *(default)*
- **Deep Review / Design**: `sonnet-high`, `opus-medium` (default when user says `opus` or asks for deep audit)
- **High-Stakes Audits / Hard Problems**: `opus-high`, `opus-max`
- Or pass any explicit model ID supported by Antigravity (`ASK_CLAUDE_SONNET_PREFIX` / `ASK_CLAUDE_OPUS_PREFIX` env overrides are supported).

#### Other Useful Flags
- `--dry-run`: Validate config, model alias, role, and token budget with **0 API calls**.
- `--max-chars <n>` / `--force`: Adjust or bypass the 24,000-char input budget guard.
- `--timeout 240`: Max wait seconds (match `NotificationTimeoutSeconds` on `run_command`).
- `--cleanup archive | delete | keep` (default: `archive`).
- `--json`: Structured JSON output (includes `diagnostic.code` such as `QUOTA_EXCEEDED` or `MODEL_UNAVAILABLE` on failure).

### 4. Transparent Synthesis & Error Handling
- Present Claude's findings clearly, distinguishing **Claude's independent verdict** from **your own judgment**. Never soften or hide disagreements.
- If the runner returns `QUOTA_EXCEEDED` or `MODEL_UNAVAILABLE`, report the exact reason and hint to the user instead of retrying blindly.
