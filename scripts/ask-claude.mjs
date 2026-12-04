#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MARKER = "[ASK_CLAUDE_ONESHOT_MODE]";
export const GUARD_STATE_DIR = path.join(os.tmpdir(), "agy-ask-claude-guard");
export const DEFAULT_MAX_CHARS = 24000;

export function getModelAliases(env = process.env) {
  const sonnetBase = env.ASK_CLAUDE_SONNET_PREFIX || "claude-sonnet-5-5";
  const opusBase = env.ASK_CLAUDE_OPUS_PREFIX || "claude-opus-5-5";
  return {
    sonnet: `${sonnetBase}-medium`,
    "sonnet-low": `${sonnetBase}-low`,
    "sonnet-medium": `${sonnetBase}-medium`,
    "sonnet-high": `${sonnetBase}-high`,
    "sonnet-max": `${sonnetBase}-max`,
    opus: `${opusBase}-medium`,
    "opus-low": `${opusBase}-low`,
    "opus-medium": `${opusBase}-medium`,
    "opus-high": `${opusBase}-high`,
    "opus-max": `${opusBase}-max`,
  };
}

export const ROLE_PREAMBLES = {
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

export function parseArgs(argv) {
  const opts = {
    model: "sonnet-medium",
    prompt: "",
    promptFile: "",
    role: "consult",
    title: "",
    timeoutSec: 240,
    cleanup: "archive",
    maxChars: DEFAULT_MAX_CHARS,
    force: false,
    dryRun: false,
    json: false,
    help: false,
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
    else if (a === "--max-chars" && i + 1 < argv.length) opts.maxChars = Number(argv[++i]) || DEFAULT_MAX_CHARS;
    else if (a === "--force") opts.force = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") opts.help = true;
  }
  return opts;
}

export function formatHelp() {
  return [
    "Usage: node ask-claude.mjs [options]",
    "  --model <alias|id>                           sonnet[-low|-medium|-high|-max], opus[-low|-medium|-high|-max], or full model ID (default: sonnet-medium)",
    "  --role <consult|review|redteam|design|debug> Consultation mode (default: consult)",
    "  --prompt <text>                              Prompt text (or pass via --prompt-file / stdin)",
    "  --prompt-file <path>                         Read prompt from UTF-8 file (recommended for long briefs)",
    "  --title <text>                               Conversation title",
    "  --timeout <sec>                              Max wait seconds (default: 240)",
    "  --cleanup <archive|delete|keep>              Post-run cleanup (default: archive)",
    `  --max-chars <n>                              Input brief character budget guard (default: ${DEFAULT_MAX_CHARS}; use --force to bypass)`,
    "  --force                                      Bypass --max-chars budget guard",
    "  --dry-run                                    Validate config, model, role, and token budget with 0 API calls",
    "  --json                                       Output structured JSON",
    "",
    "Env overrides:",
    "  ASK_CLAUDE_SONNET_PREFIX                     Override Sonnet alias prefix (default: claude-sonnet-5-5)",
    "  ASK_CLAUDE_OPUS_PREFIX                       Override Opus alias prefix (default: claude-opus-5-5)",
    "  ANTIGRAVITY_BRAIN_DIR                        Override default ~/.gemini/antigravity/brain directory",
  ].join("\n");
}

export function estimateTokens(text) {
  if (!text) return 0;
  // Rough mixed CJK/ASCII estimator: ~1 token per 3.2 chars on average
  return Math.ceil(text.length / 3.2);
}

export function classifyErrorMessage(msg) {
  const text = String(msg || "");
  if (/429|quota|rate.?limit|exhausted|capacity/i.test(text)) {
    return {
      code: "QUOTA_EXCEEDED",
      hint: "Claude quota/rate limit reached. Try a lighter tier (--model sonnet-low/medium) or wait for the quota window to reset.",
      raw: text,
    };
  }
  if (/model.*not.*found|unknown.*model|invalid.*model|unsupported.*model/i.test(text)) {
    return {
      code: "MODEL_UNAVAILABLE",
      hint: "Model ID not recognized by this Antigravity version. Pass an explicit --model <id> or set ASK_CLAUDE_SONNET_PREFIX / ASK_CLAUDE_OPUS_PREFIX.",
      raw: text,
    };
  }
  if (/timeout|timed out|deadline/i.test(text)) {
    return {
      code: "TIMEOUT",
      hint: "Consultation timed out. Retry with a larger --timeout or a more concise brief.",
      raw: text,
    };
  }
  return {
    code: "RUNTIME_ERROR",
    hint: "Inspect the error message or local transcript for details.",
    raw: text,
  };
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

export function parseTranscriptLines(lines) {
  const parts = [];
  const errors = [];
  let model = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let toolCalls = 0;

  for (const line of lines) {
    if (!line || !line.trim()) continue;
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
    } else if (
      entry.type === "ERROR" ||
      entry.type === "ERROR_MESSAGE" ||
      entry.error ||
      entry.errorMessage
    ) {
      const errText =
        (typeof entry.errorMessage === "string" && entry.errorMessage) ||
        entry.errorMessage?.userMessage ||
        (typeof entry.error === "string" && entry.error) ||
        entry.error?.message ||
        entry.message ||
        entry.content ||
        "";
      if (errText && !String(errText).includes("Single-turn circuit breaker triggered")) {
        errors.push(String(errText).trim());
      }
    }
  }

  return {
    reply: parts.join("\n\n"),
    model,
    inputTokens,
    outputTokens,
    toolCalls,
    errors,
  };
}

export function extractResponse(conversationId, brainDirOverride = process.env.ANTIGRAVITY_BRAIN_DIR) {
  const brainRoot = brainDirOverride || path.join(os.homedir(), ".gemini", "antigravity", "brain");
  const logsDir = path.join(brainRoot, conversationId, ".system_generated", "logs");
  const fullPath = path.join(logsDir, "transcript_full.jsonl");
  const compactPath = path.join(logsDir, "transcript.jsonl");
  const targetPath = fs.existsSync(fullPath) ? fullPath : compactPath;

  if (!fs.existsSync(targetPath)) {
    return {
      reply: "",
      model: "",
      inputTokens: 0,
      outputTokens: 0,
      toolCalls: 0,
      errors: [],
      transcriptPath: targetPath,
    };
  }

  const lines = fs.readFileSync(targetPath, "utf8").split(/\r?\n/).filter(Boolean);
  return {
    ...parseTranscriptLines(lines),
    transcriptPath: targetPath,
  };
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(formatHelp());
    return;
  }

  const aliases = getModelAliases(process.env);
  const resolvedModel = aliases[opts.model.toLowerCase()] || opts.model;
  const roleKey = (opts.role || "consult").toLowerCase();
  const roleLine = ROLE_PREAMBLES[roleKey] || ROLE_PREAMBLES.consult;

  let userPrompt = opts.prompt;
  if (!userPrompt && opts.promptFile) {
    userPrompt = fs.readFileSync(opts.promptFile, "utf8");
  }
  if (!userPrompt) {
    userPrompt = readStdinSyncIfPiped();
  }
  userPrompt = (userPrompt || "").trim();

  if (!userPrompt && !opts.dryRun) {
    console.error("Error: No prompt provided. Use --prompt, --prompt-file, or stdin.");
    process.exit(1);
  }

  const wrappedPrompt = [
    MARKER,
    "STRICT MODE: Single-turn text-only consultation. Do NOT call any tools.",
    roleLine,
    "---",
    userPrompt || "(dry-run sample prompt)",
  ]
    .filter(Boolean)
    .join("\n\n");

  const charCount = userPrompt.length;
  const estTokens = estimateTokens(wrappedPrompt);

  if (!opts.force && charCount > opts.maxChars) {
    const errMsg = `[ask-claude] BUDGET_GUARD: Input brief is ${charCount} chars (~${estTokens} tokens), exceeding --max-chars ${opts.maxChars}. Distill the brief first to save Claude quota, or pass --force / a higher --max-chars to proceed.`;
    if (opts.json) {
      console.log(JSON.stringify({ ok: false, errorCode: "BUDGET_GUARD", charCount, maxChars: opts.maxChars, estimatedInputTokens: estTokens, message: errMsg }, null, 2));
    } else {
      console.error(errMsg);
    }
    process.exit(2);
  }

  const addr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const token = process.env.ANTIGRAVITY_CSRF_TOKEN;

  if (opts.dryRun) {
    const summary = {
      dryRun: true,
      envReady: Boolean(addr && token),
      role: roleKey,
      requestedModel: resolvedModel,
      charCount,
      maxChars: opts.maxChars,
      estimatedInputTokens: estTokens,
      cleanup: opts.cleanup,
      timeoutSec: opts.timeoutSec,
      brainDir: process.env.ANTIGRAVITY_BRAIN_DIR || path.join(os.homedir(), ".gemini", "antigravity", "brain"),
    };
    if (opts.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(
        `[ask-claude] DRY-RUN OK | envReady=${summary.envReady} | role=${summary.role} | model=${summary.requestedModel} | chars=${summary.charCount}/${summary.maxChars} (~${summary.estimatedInputTokens} tokens)`
      );
    }
    return;
  }

  if (!addr || !token) {
    console.error("Error: ANTIGRAVITY_LS_ADDRESS and ANTIGRAVITY_CSRF_TOKEN must be set (run inside Antigravity shell).");
    process.exit(1);
  }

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

    const timedOut = state !== "RUN_STATE_IDLE";
    const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(1));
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

    let diagnostic = null;
    if (!extracted.reply) {
      if (extracted.errors.length > 0) {
        diagnostic = classifyErrorMessage(extracted.errors.join(" | "));
      } else if (timedOut) {
        diagnostic = classifyErrorMessage(`Consultation timed out after ${opts.timeoutSec}s`);
      }
    }

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            ok: Boolean(extracted.reply),
            conversationId: cid,
            role: roleKey,
            requestedModel: resolvedModel,
            actualModel: extracted.model || resolvedModel,
            runState: state,
            timedOut,
            elapsedSec,
            inputTokens: extracted.inputTokens,
            outputTokens: extracted.outputTokens,
            toolCalls: extracted.toolCalls,
            cleanup: cleanupStatus,
            diagnostic,
            reply: extracted.reply,
          },
          null,
          2
        )
      );
      if (!extracted.reply && diagnostic) process.exit(1);
      return;
    }

    console.log(
      `[ask-claude] role=${roleKey} | model=${extracted.model || resolvedModel} | elapsed=${elapsedSec}s | tokens=${extracted.inputTokens}in/${extracted.outputTokens}out | cleanup=${cleanupStatus} | id=${cid}`
    );
    console.log("---");
    if (extracted.reply) {
      console.log(extracted.reply);
    } else if (diagnostic) {
      console.error(`[ask-claude] ${diagnostic.code}: ${diagnostic.raw}`);
      console.error(`[ask-claude] Hint: ${diagnostic.hint}`);
      process.exit(1);
    } else {
      console.log("(empty response)");
    }
  } finally {
    cleanupGuardFlag(cid);
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    const diag = classifyErrorMessage(err.message);
    console.error(`[ask-claude] ${diag.code}: ${diag.raw}`);
    console.error(`[ask-claude] Hint: ${diag.hint}`);
    process.exit(1);
  });
}
