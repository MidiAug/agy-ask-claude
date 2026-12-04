# Ask Claude (One-Shot)

When the user asks to consult Claude/Opus/Sonnet ("问一下 opus/sonnet/claude", "叫 claude 红队/评审/设计/排障", "ask claude/opus", "second opinion from claude"):
1. Do NOT use `invoke_subagent`; load and follow the `ask-claude` skill (`skills/ask-claude/SKILL.md`).
2. Default runner: `"$HOME/.gemini/config/plugins/ask-claude/scripts/ask-claude.mjs"` (or derive from this rule's header path).
3. Keep briefs neutral/distilled (`<= 24k chars`), and report Claude's disagreements transparently.
