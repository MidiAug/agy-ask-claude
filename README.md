# Ask Claude (One-Shot) — Antigravity Plugin

[![CI](https://github.com/MidiAug/agy-ask-claude/actions/workflows/ci.yml/badge.svg)](https://github.com/MidiAug/agy-ask-claude/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

> Single-turn, zero-tool Claude (Sonnet / Opus) consultation plugin for **Antigravity**.  
> Let Gemini handle broad repo reading & execution, and invoke Claude for a **1-turn independent second opinion, red-team audit, or architecture review** — without burning Claude quota on multi-turn tool loops.

---

## Why This Plugin Exists

In Antigravity, Claude quotas are tight and drained primarily by **multi-turn tool loops** and **workspace rule prefix taxes**:

| Workflow | Turns | Workspace Rules Injected? | Typical Input Overhead | Risk of Hitting 429 |
| :--- | :---: | :---: | :--- | :---: |
| Switching main chat / subagent to Claude | 4–15+ turns | Yes (every turn) | High (file reads + tool outputs × N turns) | High |
| **Ask Claude (One-Shot)** | **Hard-capped at 1** | **No** (`projectId` omitted) | **Lean** (distilled brief only, `<= 24k chars` guard) | **Minimal** |

```text
Main Agent (Gemini)                  Ask Claude Plugin                     Claude (Sonnet / Opus)
───────────────────                  ─────────────────                     ──────────────────────
1. Reads files & logs   ──►  2. Writes neutral XML brief       ──►  3. Single-turn text reply
   (1M context / cheap)         Checks --max-chars budget              (No workspace rules injected)
                                Launches detached conversation         (All tools HARD-DENIED)
                                (hooks.json guards this ID)            (2nd turn HARD-TERMINATED)
4. Synthesizes verdict  ◄──  5. Extracts reply & archives conv ◄──
```

### Key Features

- **Physical 1-Turn Circuit Breaker**: `hooks.json` + `scripts/guard-hook.mjs` hard-denies all `PreToolUse` calls and hard-terminates any 2nd `PreInvocation` — strictly scoped to conversations launched by this plugin (normal conversations pass through untouched).
- **Input Budget Guard (`--max-chars`)**: Defaults to `24,000` chars (~6k–8k tokens) so the main agent cannot accidentally dump massive raw logs into Claude (bypass explicitly with `--force`).
- **Lean Progressive Disclosure**: `rules/AGENTS.md` is kept ultra-compact (~90 tokens) so it adds negligible prefix tax when you are not consulting Claude; full instructions live in `SKILL.md` and load only on demand.
- **5 Specialized Consultation Modes (`--role`)**: `consult`, `review`, `redteam`, `design`, and `debug` — orthogonal to model/reasoning tiers (`--model`).
- **Debiased Second Opinion (`Neutral Brief Protocol`)**: Enforces XML isolation (`<objective_context>`, `<question>`, optional `<main_agent_draft>`) plus anti-anchoring, permission-to-approve (no forced nitpicking), and anti-hallucination directives.
- **Actionable Error Diagnostics & `--dry-run`**: Distinguishes `QUOTA_EXCEEDED`, `MODEL_UNAVAILABLE`, and `TIMEOUT` cleanly, and provides `--dry-run` for zero-cost installation checks.
- **Zero Dependencies & Cross-Platform**: Pure Node.js (`>= 18`), tested on Windows, macOS, and Linux via GitHub Actions.

---

## Installation

Clone directly into Antigravity's plugins directory (works in PowerShell, bash, and zsh):

```bash
git clone https://github.com/MidiAug/agy-ask-claude.git "$HOME/.gemini/config/plugins/ask-claude"
```

Verify your setup with **0 API calls**:

```bash
node "$HOME/.gemini/config/plugins/ask-claude/scripts/ask-claude.mjs" --dry-run --prompt "test"
```

Antigravity auto-discovers plugins in `~/.gemini/config/plugins/` — no manual edits to `config.json` are needed, and it activates on your next turn.

### Prerequisites
- **Antigravity** (Desktop or CLI) with Claude (Sonnet / Opus) models available
- **Node.js 18+** (`node` on `PATH`)

---

## Usage

### 1. Natural Language Triggers (Recommended)
Just ask your main agent in any workspace conversation:

- *"Ask Opus to red-team this architecture design."*
- *"Get a second opinion from Sonnet on whether this diff has any blocking bugs."*
- *"问一下 opus，这个实验设计有没有隐藏的混淆因子？"*
- *"叫 claude 帮我排障一下这段报错日志。"*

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
| `--max-chars` | `<number>` | `24000` | Input brief character budget guard |
| `--force` | flag | `false` | Bypass `--max-chars` guard |
| `--dry-run` | flag | `false` | Validate setup & estimate tokens with 0 API calls |
| `--timeout` | `<seconds>` | `240` | Max wait time before returning |
| `--cleanup` | `archive`, `delete`, `keep` | `archive` | Post-run conversation cleanup |
| `--json` | flag | `false` | Emit structured JSON output |

### Environment Overrides
- `ASK_CLAUDE_SONNET_PREFIX` — Override Sonnet alias prefix (default: `claude-sonnet-5-5`)
- `ASK_CLAUDE_OPUS_PREFIX` — Override Opus alias prefix (default: `claude-opus-5-5`)
- `ANTIGRAVITY_BRAIN_DIR` — Override default `~/.gemini/antigravity/brain` transcript directory

### Note on Hook Overhead
`hooks.json` attaches `guard-hook.mjs` to `PreInvocation` and `PreToolUse` (`matcher: "*"`). For normal conversations without the one-shot marker, the script exits immediately with pass-through (`allow` / `{}`) and adds only a tiny local Node.js startup latency (tens of ms) per tool call. Orphan temp flags older than 1 hour are pruned automatically.

---

## 中文简介

这是一个面向 **Antigravity** 的「单轮、零工具」Claude 专家咨询插件，解决 AGY 下 Claude 额度极紧、容易被多轮工具循环打穿 429 的痛点：
- **Gemini 干粗活 + Claude 关键一击**：主 Agent 负责读全仓、查日志并蒸馏成中立简报；Claude 只跑 1 轮纯文本深度思考，且不注入工作区重规则。
- **双重防爆额度**：`hooks.json` 底层物理拦截所有工具调用并熔断第 2 轮推理；同时内置 `--max-chars 24000` 输入预算护栏防止主 Agent 误塞超大日志。
- **5 种模式 × 去偏置简报**：支持 `consult` / `review` / `redteam` / `design` / `debug`，用 XML 隔离事实与草案，内置反锚定与“允许直接给基本可行（禁止硬凑挑刺）”指令。
- **零成本验装**：支持 `--dry-run` 0 消耗检查环境，内置 429 额度耗尽 / 模型不可用 / 超时的清晰诊断提示。

---

## Development & Testing

```bash
node --test tests/ask-claude.test.mjs
```

## Uninstall

Disable or uninstall **Ask Claude (One-Shot)** from Antigravity's **Customizations** page, or remove `~/.gemini/config/plugins/ask-claude`.

## License

[MIT](./LICENSE) © 2026 MidiAug
