#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MARKER = "[ASK_CLAUDE_ONESHOT_MODE]";
const GUARD_STATE_DIR = path.join(os.tmpdir(), "agy-ask-claude-guard");

const SONNET_BASE = process.env.ASK_CLAUDE_SONNET_PREFIX || "claude-sonnet-5-5";
const OPUS_BASE = process.env.ASK_CLAUDE_OPUS_PREFIX || "claude-opus-5-5";

const MODEL_ALIASES = {
  sonnet: `${SONNET_BASE}-medium`,
  "sonnet-low": `${SONNET_BASE}-low`,
  "sonnet-medium": `${SONNET_BASE}-medium`,
  "sonnet-high": `${SONNET_BASE}-high`,
  "sonnet-max": `${SONNET_BASE}-max`,
  opus: `${OPUS_BASE}-medium`,
  "opus-low": `${OPUS_BASE}-low`,
  "opus-medium": `${OPUS_BASE}-medium`,
  "opus-high": `${OPUS_BASE}-high`,
  "opus-max": `${OPUS_BASE}-max`,
};

const ROLE_PREAMBLES = {
  consult: [
    "Role: Independent Technical Consultant (Second Opinion).",
    "Give a direct verdict first, then key reasoning, trade-offs, and boundary conditions.",
    "Be concise and objective; do not pad the response.",
  ].join(" "),
  review: [
    "Role: Senior Technical Reviewer.",
    "Evaluate the provided material for correctness, edge cases, maintainability, and rigor.",
    "Classify findings strictly as [Blocker], [Major], or [Minor].",
    "If no substantive flaws exist, explicitly state 'Viable / No blocking issues' instead of inventing nitpicks.",
  ].join(" "),
  redteam: [
    "Role: Rigorous Red-Team Auditor.",
    "Stress-test core assumptions, hidden failure modes, security/logic holes, and experimental confounders.",
    "Acknowledge what is sound in 1-2 sentences, then focus on substantive flaws.",
    "Every criticism must include a concrete failure scenario or counterexample and an actionable fix.",
  ].join(" "),
  design: [
    "Role: Principal Architecture & Methodology Designer.",
    "Synthesize the constraints and propose 2-3 viable options with an explicit trade-off comparison, a clear top recommendation, and prioritized implementation steps.",
  ].join(" "),
  debug: [
    "Role: Principal Debugging Specialist (Text-Only).",
    "Rank the top 3 root-cause hypotheses by likelihood based strictly on the provided logs/code, explain why each fits or does not fit, and output a minimal verification checklist for the main agent to run next.",
  ].join(" "),
};

function parseArgs(argv) {
  const opts = {
    model: "sonnet-medium",
    prompt: "",
    promptFile: "",
    role: "consult",
    title: "",
    timeoutSec: 240,
    cleanup: "archive",
    json: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--model" && i + 1 < argv.length) opts.model = argv[++i];
    else if (a === "--prompt" && i + 1 < argv.length) opts.prompt = argv[++i];
    else if (a === "--prompt-file" && i + 1 < argv.length) opts.promptFile = argv[++i];
    else if (a === "--role" && i + 1 < argv.length) opts.role = argv[++i];
    else if (a === "--title" && i + 1 < argv.length) opts.title = argv[++i];
    else if (a === "--timeout" && i + 1 < argv.length) opts.timeoutSec = Number(argv[++i]) || 240;
    else if (a === "--cleanup" && i + 1 < argv.length) opts.cleanup = argv[++i];
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        [
          "Usage: node ask-claude.mjs [options]",
          "  --model <alias|id>                       sonnet[-low|-medium|-high|-max], opus[-low|-medium|-high|-max], or full model ID (default: sonnet-medium)",
          "  --role <consult|review|redteam|design|debug> Consultation mode (default: consult)",
          "  --prompt <text>                          Prompt text (or pass via --prompt-file / stdin)",
          "  --prompt-file <path>                     Read prompt from UTF-8 file (recommended for long briefs)",
          "  --title <text>                           Conversation title",
          "  --timeout <sec>                          Max wait seconds (default: 240)",
          "  --cleanup <archive|delete|keep>          Post-run cleanup (default: archive)",
          "  --json                                   Output structured JSON",
          "",
          "Env overrides:",
          "  ASK_CLAUDE_SONNET_PREFIX                 Override Sonnet alias prefix (default: claude-sonnet-5-5)",
          "  ASK_CLAUDE_OPUS_PREFIX                   Override Opus alias prefix (default: claude-opus-5-5)",
        ].join("\n")
      );
      process.exit(0);
    }
  }
  return opts;
}

function readStdinSyncIfPiped() {
  if (process.stdin.isTTY) return "";
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

async function rpc(addr, token, method, bodyObj) {
  const res = await fetch(`http://${addr}/product.v1.ConversationService/${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Connect-Protocol-Version": "1",
      "x-antigravity-csrf-token": token,
    },
    body: JSON.stringify(bodyObj),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} failed (HTTP ${res.status}): ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanupGuardFlag(conversationId) {
  if (!conversationId) return;
  try {
    const safeId = String(conversationId).replace(/[^a-zA-Z0-9_-]/g, "_");
    fs.rmSync(path.join(GUARD_STATE_DIR, `${safeId}.flag`), { force: true });
  } catch {}
}

function extractResponse(conversationId) {
  const logsDir = path.join(
    os.homedir(),
    ".gemini",
    "antigravity",
    "brain",
    conversationId,
    ".system_generated",
    "logs"
  );
  const fullPath = path.join(logsDir, "transcript_full.jsonl");
  const compactPath = path.join(logsDir, "transcript.jsonl");
  const targetPath = fs.existsSync(fullPath) ? fullPath : compactPath;

  if (!fs.existsSync(targetPath)) {
    return { reply: "", model: "", inputTokens: 0, outputTokens: 0, toolCalls: 0, transcriptPath: targetPath };
  }

  const lines = fs.readFileSync(targetPath, "utf8").split(/\r?\n/).filter(Boolean);
  const parts = [];
  let model = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let toolCalls = 0;

  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type === "PLANNER_RESPONSE") {
      if (entry.model) model = entry.model;
      if (typeof entry.input_tokens === "number") inputTokens += entry.input_tokens;
      if (typeof entry.output_tokens === "number") outputTokens += entry.output_tokens;
      if (typeof entry.content === "string" && entry.content.trim()) {
        parts.push(entry.content.trim());
      }
      if (Array.isArray(entry.tool_calls)) {
        toolCalls += entry.tool_calls.length;
      }
    }
  }

  return {
    reply: parts.join("\n\n"),
    model,
    inputTokens,
    outputTokens,
    toolCalls,
    transcriptPath: targetPath,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const token = process.env.ANTIGRAVITY_CSRF_TOKEN;

  if (!addr || !token) {
    console.error("Error: ANTIGRAVITY_LS_ADDRESS and ANTIGRAVITY_CSRF_TOKEN must be set (run inside Antigravity shell).");
    process.exit(1);
  }

  let userPrompt = opts.prompt;
  if (!userPrompt && opts.promptFile) {
    userPrompt = fs.readFileSync(opts.promptFile, "utf8");
  }
  if (!userPrompt) {
    userPrompt = readStdinSyncIfPiped();
  }
  userPrompt = (userPrompt || "").trim();
  if (!userPrompt) {
    console.error("Error: No prompt provided. Use --prompt, --prompt-file, or stdin.");
    process.exit(1);
  }

  const resolvedModel = MODEL_ALIASES[opts.model.toLowerCase()] || opts.model;
  const roleKey = (opts.role || "consult").toLowerCase();
  const roleLine = ROLE_PREAMBLES[roleKey] || ROLE_PREAMBLES.consult;

  const wrappedPrompt = [
    MARKER,
    "STRICT MODE: Single-turn text-only consultation. Do NOT call any tools.",
    roleLine,
    "---",
    userPrompt,
  ]
    .filter(Boolean)
    .join("\n\n");

  const t0 = Date.now();
  // Deliberately omit projectId so heavy workspace AGENTS.md / rules are NOT injected into Claude's input tokens.
  const created = await rpc(addr, token, "CreateConversation", {
    title: opts.title || `[ask-claude:${roleKey}] ${resolvedModel}`,
    model: resolvedModel,
    tags: ["ask-claude-oneshot"],
    prompt: [{ text: wrappedPrompt }],
  });

  const cid = created?.conversation?.id;
  if (!cid) {
    throw new Error(`CreateConversation returned no id: ${JSON.stringify(created)}`);
  }

  let state = created?.conversation?.state?.runState || "RUN_STATE_RUNNING";
  const deadline = t0 + opts.timeoutSec * 1000;

  try {
    while (state !== "RUN_STATE_IDLE" && Date.now() < deadline) {
      await sleep(1500);
      const info = await rpc(addr, token, "GetConversation", { conversationId: cid });
      state = info?.state?.runState || state;
    }

    const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(1));
    // Brief settle delay for transcript flush
    await sleep(300);
    const extracted = extractResponse(cid);

    let cleanupStatus = "kept";
    try {
      if (opts.cleanup === "delete") {
        await rpc(addr, token, "DeleteConversation", { conversationId: cid });
        cleanupStatus = "deleted";
      } else if (opts.cleanup === "archive") {
        await rpc(addr, token, "UpdateConversation", {
          conversationId: cid,
          annotations: { archived: true },
        });
        cleanupStatus = "archived";
      }
    } catch (e) {
      cleanupStatus = `cleanup_failed: ${e.message}`;
    }

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            conversationId: cid,
            role: roleKey,
            requestedModel: resolvedModel,
            actualModel: extracted.model || resolvedModel,
            runState: state,
            elapsedSec,
            inputTokens: extracted.inputTokens,
            outputTokens: extracted.outputTokens,
            toolCalls: extracted.toolCalls,
            cleanup: cleanupStatus,
            reply: extracted.reply,
          },
          null,
          2
        )
      );
      return;
    }

    console.log(
      `[ask-claude] role=${roleKey} | model=${extracted.model || resolvedModel} | elapsed=${elapsedSec}s | tokens=${extracted.inputTokens}in/${extracted.outputTokens}out | cleanup=${cleanupStatus} | id=${cid}`
    );
    console.log("---");
    console.log(extracted.reply || "(empty response)");
  } finally {
    cleanupGuardFlag(cid);
  }
}

main().catch((err) => {
  console.error(`[ask-claude] ERROR: ${err.message}`);
  process.exit(1);
});
