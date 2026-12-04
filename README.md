# Ask Claude (One-Shot) — Antigravity Plugin

> Single-turn, zero-tool Claude (Sonnet / Opus) consultation plugin for **Antigravity**.  
> Get an independent second opinion, red-team audit, or architecture review from Claude **without burning quota on multi-turn tool loops**.

---

## Why This Plugin Exists

When you switch to Claude or spawn a Claude subagent inside a workspace, it often burns multiple turns reading files, grepping, and calling tools — quickly consuming Claude quota even when your main agent (e.g., Gemini) already has the full context.

**Ask Claude (One-Shot)** solves this with a **physical 1-turn hard cap** enforced by Antigravity hooks:

```text
Main Agent (Gemini)                  Ask Claude Plugin                     Claude (Sonnet / Opus)
───────────────────                  ─────────────────                     ──────────────────────
1. Reads files & logs   ──►  2. Writes neutral XML brief       ──►  3. Single-turn text reply
                                Launches isolated conversation         (No workspace rules injected)
                                (hooks.json guards this ID)            (All tools HARD-DENIED)
                                                                       (2nd turn HARD-TERMINATED)
4. Synthesizes verdict  ◄──  5. Extracts reply & archives conv ◄──
```

### Key Features

- **Physical 1-Turn Circuit Breaker**: `hooks.json` + `scripts/guard-hook.mjs` hard-denies all `PreToolUse` calls and hard-terminates any 2nd `PreInvocation` — scoped strictly to conversations launched by this plugin (zero impact on your normal chats).
- **Lean Input Tokens**: Creates a workspace-detached conversation (omitting `projectId`) so heavy workspace `AGENTS.md` / rules are not billed into Claude's input tokens.
- **5 Specialized Consultation Modes (`--role`)**: `consult`, `review`, `redteam`, `design`, and `debug` — cleanly separated from model/reasoning tiers (`--model`).
- **Debiased Second Opinion (Neutral Brief Protocol)**: Uses XML boundaries (`<objective_context>`, `<question>`, optional `<main_agent_draft>`) plus built-in anti-anchoring, permission-to-approve, and anti-hallucination directives to prevent sycophancy and forced nitpicking.
- **Zero Dependencies & Cross-Platform**: Pure Node.js (`>= 18`), works on Windows (PowerShell), macOS, and Linux.

---

## Installation

Clone this repository directly into Antigravity's plugins directory:

**macOS / Linux / PowerShell (cross-platform):**
```bash
git clone https://github.com/MidiAug/agy-ask-claude.git "$HOME/.gemini/config/plugins/ask-claude"
```

Antigravity auto-discovers plugins in `~/.gemini/config/plugins/` — no manual edits to `config.json` are required, and it takes effect on your next turn.

### Prerequisites
- **Antigravity** (Desktop or CLI) with Claude (Sonnet / Opus) models available in your account
- **Node.js 18+** (`node` on `PATH`)

---

## Usage

### 1. Natural Language Triggers (Recommended)
Just ask your main agent in any workspace conversation:

- *"Ask Opus to red-team this architecture design."*
- *"Get a second opinion from Sonnet on whether this diff has any blocking bugs."*
- *"问一下 opus，这个实验设计有没有隐藏的混淆因子？"*
- *"叫 claude 帮我排障一下这段报错日志。"*

The main agent will gather the relevant context, write an objective brief, invoke Claude for one turn, and bring the independent verdict back into your main thread.

### 2. Direct CLI Invocation (Inside Antigravity Shell)
```bash
node "$HOME/.gemini/config/plugins/ask-claude/scripts/ask-claude.mjs" \
  --model opus-medium \
  --role redteam \
  --prompt-file "/path/to/brief.md"
```

| Flag | Values | Default | Description |
| :--- | :--- | :--- | :--- |
| `--model` | `sonnet[-low\|-medium\|-high\|-max]`, `opus[-low\|-medium\|-high\|-max]`, or full model ID | `sonnet-medium` | Target Claude model & reasoning effort |
| `--role` | `consult`, `review`, `redteam`, `design`, `debug` | `consult` | Consultation mode & output contract |
| `--prompt` | `<text>` | — | Inline prompt (or use `--prompt-file` / stdin) |
| `--prompt-file` | `<path>` | — | Read UTF-8 brief from file (recommended) |
| `--timeout` | `<seconds>` | `240` | Max wait time before returning |
| `--cleanup` | `archive`, `delete`, `keep` | `archive` | Post-run conversation cleanup |
| `--json` | flag | `false` | Emit structured JSON output |

### Model ID Compatibility
Default aliases map to `claude-sonnet-5-5-*` and `claude-opus-5-5-*`. If your Antigravity version uses different model IDs, you can either pass `--model <exact-model-id>` directly or set environment overrides:
- `ASK_CLAUDE_SONNET_PREFIX` (default: `claude-sonnet-5-5`)
- `ASK_CLAUDE_OPUS_PREFIX` (default: `claude-opus-5-5`)

---

## 中文简介

这是一个面向 **Antigravity** 的「单轮、零工具」Claude 专家咨询插件：
- **省额度硬熔断**：通过 `hooks.json` 在底层强制禁止 Claude 调用工具并熔断第 2 轮推理，仅作用于本插件发起的临时对话，完全不影响日常会话。
- **5 种模式 × 多档算力**：支持常规咨询（`consult`）、代码/方案评审（`review`）、红队审计（`redteam`）、架构设计（`design`）和排障清单（`debug`），自由搭配 Sonnet / Opus 的 `low/medium/high/max` 档位。
- **去偏置简报协议**：强制主 Agent 用 XML 分离客观事实与主观草案，并内置反锚定、允许给出“基本可行”（拒绝硬凑挑刺）与缺信息直说原则。

---

## Uninstall

Disable or uninstall **Ask Claude (One-Shot)** from Antigravity's **Customizations** page, or remove the directory `~/.gemini/config/plugins/ask-claude`.

## License

[MIT](./LICENSE) © 2026 MidiAug
