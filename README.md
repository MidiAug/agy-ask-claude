# Ask Claude (One-Shot) — Google Antigravity Plugin

[![CI](https://github.com/MidiAug/agy-ask-claude/actions/workflows/ci.yml/badge.svg)](https://github.com/MidiAug/agy-ask-claude/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/MidiAug/agy-ask-claude)](https://github.com/MidiAug/agy-ask-claude/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

**Ask Claude (One-Shot)** (`ask-claude`) is an open-source, zero-dependency plugin for **Google Antigravity (AGY)** that lets your primary agent (such as Gemini) consult **Claude Sonnet or Claude Opus** for a **strict single-turn, zero-tool second opinion** — without burning Claude quota on multi-turn tool loops or hitting `429 Quota Exceeded` walls.

> **TL;DR**: Let Gemini handle broad repository reading, log digging, and code edits; invoke Claude for **exactly 1 pure-reasoning turn** (`consult`, `review`, `redteam`, `design`, `debug`) guarded by a physical Antigravity `hooks.json` circuit breaker and a `24,000`-char input budget cap.

---

## How Does It Save Claude Quota in Google Antigravity?

In Google Antigravity, third-party Claude (Sonnet / Opus) quotas are tight and drained mainly by **multi-turn tool loops** (reading dozens of files, grepping, retrying) and **workspace rule prefix taxes** injected on every turn.

| Approach in Antigravity | Max Turns | Workspace Rules Injected? | Tool Loops Allowed? | Typical Claude Quota Cost |
| :--- | :---: | :---: | :---: | :--- |
| Switching main chat to Claude | Unbounded | Yes (every turn) | Yes | Very High (fast 429) |
| Spawning a Claude subagent | Unbounded | Yes (every turn) | Yes | High |
| **Ask Claude (One-Shot)** | **Hard-capped at 1** | **No** (`projectId` omitted) | **Hard-denied via Hook** | **Minimal (1 distilled brief only)** |

```text
Main Agent (Gemini)                  Ask Claude Plugin                     Claude (Sonnet / Opus)
───────────────────                  ─────────────────                     ──────────────────────
1. Reads files & logs   ──►  2. Writes neutral XML brief       ──►  3. Single-turn text reply
   (1M context / cheap)         Checks --max-chars budget              (No workspace rules injected)
                                Launches detached conversation         (All tools HARD-DENIED)
                                (hooks.json guards this ID)            (2nd turn HARD-TERMINATED)
4. Synthesizes verdict  ◄──  5. Extracts reply & archives conv ◄──
```

### Core Engineering Highlights
- **Physical 1-Turn Circuit Breaker**: `hooks.json` + `scripts/guard-hook.mjs` hard-denies every `PreToolUse` call and hard-terminates any 2nd `PreInvocation` — strictly scoped to conversations tagged by this plugin (your normal Antigravity chats pass through untouched).
- **Input Budget Guard (`--max-chars`)**: Defaults to `24,000` chars (~6k–8k tokens) so the main agent cannot accidentally dump massive raw logs into Claude (explicitly override with `--force`).
- **Progressive Disclosure (`~90` Tokens Always-On)**: `rules/AGENTS.md` stays ultra-short to avoid prefix tax; full instructions live in `skills/ask-claude/SKILL.md` and load only on demand.
- **5 Specialized Consultation Modes (`--role`)**: `consult`, `review`, `redteam`, `design`, and `debug` — decoupled from model/reasoning tiers (`--model`).
- **Debiased Second Opinion (`Neutral Brief Protocol`)**: Isolates facts from opinions with XML tags (`<objective_context>`, `<question>`, optional `<main_agent_draft>`) and injects anti-anchoring, permission-to-approve (no forced nitpicking), and anti-hallucination constraints.
- **Structured Error Diagnostics & `--dry-run`**: Cleanly classifies `QUOTA_EXCEEDED` (429), `MODEL_UNAVAILABLE`, and `TIMEOUT`, and ships a zero-cost `--dry-run` self-check.
- **Zero Dependencies & Cross-Platform**: Pure Node.js (`>= 18`), CI-tested on Linux, macOS, and Windows.

---

## Quickstart: Install & Verify in 30 Seconds

### 1. Clone into Antigravity's plugins directory
Works identically in PowerShell, bash, and zsh:

```bash
git clone https://github.com/MidiAug/agy-ask-claude.git "$HOME/.gemini/config/plugins/ask-claude"
```

### 2. Verify with 0 API Calls (`--dry-run`)
```bash
node "$HOME/.gemini/config/plugins/ask-claude/scripts/ask-claude.mjs" --dry-run --prompt "test"
```

Antigravity auto-discovers plugins under `~/.gemini/config/plugins/` — no manual edits to `config.json` are required, and it activates on your next conversation turn.

### Prerequisites
- **Google Antigravity** (Desktop or CLI) with Claude (Sonnet / Opus) enabled on your account
- **Node.js 18+** (`node` on `PATH`)

---

## Usage

### Natural Language Triggers (Recommended)
In any Antigravity workspace conversation, just ask your main agent:
- *"Ask Opus to red-team this architecture design."*
- *"Get a second opinion from Sonnet on whether this diff has any blocking bugs."*
- *"Ask Claude to debug this stack trace and give me a verification checklist."*
- *"问一下 opus，这个实验设计有没有隐藏的混淆因子？"*
- *"叫 claude 帮我评审一下这段改动，只抓实质性硬伤。"*

### Direct CLI Reference (Inside Antigravity Shell)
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

---

## Frequently Asked Questions (FAQ)

### How do I stop Claude from burning my Google Antigravity quota?
Instead of switching your main chat or subagent to Claude (which triggers multi-turn file reads and workspace rule injections), keep Gemini as your primary agent to read files and distill context, and use `ask-claude` to call Claude for **1 text-only turn** with all tools hard-blocked by `hooks.json`.

### How does Ask Claude prevent anchoring bias when Gemini summarizes context for Claude?
`skills/ask-claude/SKILL.md` enforces the **Neutral Brief Protocol**: the main agent must put raw facts inside `<objective_context>`, ask neutral questions inside `<question>`, and either omit `<main_agent_draft>` (blind review) or place it last. Meanwhile, `guard-hook.mjs` injects explicit anti-anchoring and permission-to-approve directives so Claude pushes back on flawed drafts and avoids inventing nitpicks.

### Does the hook affect my normal Antigravity conversations?
No. `guard-hook.mjs` checks for the internal `[ASK_CLAUDE_ONESHOT_MODE]` marker before activating. Untagged conversations immediately receive pass-through (`allow` / `{}`), adding only a tiny local Node.js startup overhead (tens of milliseconds) per tool call. Orphan temp flags older than 1 hour are pruned automatically.

### What if a newer Antigravity release changes Claude model IDs?
You can pass any exact model ID supported by your Antigravity installation via `--model <model-id>`, or update the alias prefixes globally with `ASK_CLAUDE_SONNET_PREFIX` and `ASK_CLAUDE_OPUS_PREFIX`.

### Antigravity 里 Claude 额度太少怎么办？为什么装这个插件能省额度？
Antigravity 中 Claude 额度主要被「多轮工具调用循环」和「每轮重复注入工作区规则」消耗。安装本插件后，由 Gemini 负责读代码、查日志并整理客观简报，Claude 仅在脱离工作区的隔离会话中执行 **1 轮纯文本深度思考**，底层由 `hooks.json` 物理拦截一切工具调用与第 2 轮推理，并配合 `--max-chars 24000` 预算护栏，把每一分 Claude 额度都用在刀刃上。

---

## Machine-Readable Index & Testing

- **AI / LLM Index**: See [`llms.txt`](./llms.txt) for a concise machine-readable overview.
- **Run Unit Tests**:
  ```bash
  node --test tests/ask-claude.test.mjs
  ```

## Uninstall

Disable or uninstall **Ask Claude (One-Shot)** from Antigravity's **Customizations** page, or delete `~/.gemini/config/plugins/ask-claude`.

## License

[MIT](./LICENSE) © 2026 MidiAug
