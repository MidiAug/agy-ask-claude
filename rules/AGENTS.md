# Ask Claude (One-Shot) Routing Rules

When the user asks to consult Claude, Opus, or Sonnet (e.g., "问一下 opus/sonnet/claude", "叫 claude 红队/审计/评审/设计/排障", "ask claude/opus/sonnet", "get a second opinion from claude"):

1. **Do NOT use `invoke_subagent`** or tell the user you cannot call Claude. Activate the `ask-claude` skill instead.
2. **Gather objective context first**: Read all relevant workspace files/logs yourself, then write a **neutral, debiased** brief to a temporary scratch file (follow the Neutral Brief Protocol in `skills/ask-claude/SKILL.md` — separate `<objective_context>` from `<question>`, avoid leading questions, and keep any `<main_agent_draft>` at the end or omitted for blind review).
3. **Run the single-turn runner** (default script path `"$HOME/.gemini/config/plugins/ask-claude/scripts/ask-claude.mjs"`, or derive from this rule's header path if installed elsewhere):
   - **Model selection**: Default to `sonnet-medium` for general questions/reviews; use `opus-medium` when the user says `opus` or requests deep architecture/red-team audits; honor explicit tiers (`-low`, `-medium`, `-high`, `-max`) or full model IDs.
   - **Role selection**: Pick `--role` matching intent — `consult` (default), `review`, `redteam`, `design`, or `debug`.
4. **Transparent synthesis**: Present Claude's findings clearly, distinguishing Claude's independent verdict from your own. Never hide or soften disagreements when Claude pushes back on your prior draft.
