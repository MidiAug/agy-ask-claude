import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  MARKER,
  classifyErrorMessage,
  estimateTokens,
  getModelAliases,
  parseArgs,
  parseTranscriptLines,
} from "../scripts/ask-claude.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const GUARD_SCRIPT = path.join(ROOT, "scripts", "guard-hook.mjs");
const RUNNER_SCRIPT = path.join(ROOT, "scripts", "ask-claude.mjs");

function runGuard(event, payload) {
  const input = typeof payload === "string" ? payload : JSON.stringify(payload);
  const res = spawnSync(process.execPath, [GUARD_SCRIPT, "--event", event], {
    input,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `guard-hook exited with ${res.status}: ${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

test("guard-hook passes through untagged conversations untouched", () => {
  const toolOut = runGuard("pre-tool-use", {
    conversationId: "normal-session-1",
    lastUserInput: "Please read README.md",
  });
  assert.equal(toolOut.decision, "allow");

  const invOut = runGuard("pre-invocation", {
    conversationId: "normal-session-1",
    invocationNum: 3,
    lastUserInput: "Continue",
  });
  assert.deepEqual(invOut, {});
});

test("guard-hook enforces turn-1 constraint, tool denial, and turn-2 termination on tagged sessions", () => {
  const cid = `unit-test-${Date.now()}`;
  const flagPath = path.join(os.tmpdir(), "agy-ask-claude-guard", `${cid}.flag`);
  try {
    const turn1 = runGuard("pre-invocation", {
      conversationId: cid,
      invocationNum: 0,
      lastUserInput: `${MARKER}\nReview this snippet`,
    });
    const sysMsg = turn1?.injectSteps?.[0]?.systemMessage?.systemMessage || "";
    assert.ok(sysMsg.includes("NO TOOLS"));
    assert.ok(sysMsg.includes("ANTI-ANCHORING"));
    assert.ok(sysMsg.includes("PERMISSION TO APPROVE"));

    const toolDeny = runGuard("pre-tool-use", { conversationId: cid });
    assert.equal(toolDeny.decision, "deny");

    const turn2 = runGuard("pre-invocation", { conversationId: cid, invocationNum: 1 });
    assert.equal(turn2.terminationBehavior, "terminate");
  } finally {
    fs.rmSync(flagPath, { force: true });
  }
});

test("guard-hook fails open on malformed stdin", () => {
  const out = runGuard("pre-tool-use", "{not-valid-json");
  assert.equal(out.decision, "allow");
});

test("ask-claude CLI --dry-run and budget guard (--max-chars / --force)", () => {
  const dry = spawnSync(
    process.execPath,
    [RUNNER_SCRIPT, "--dry-run", "--json", "--model", "opus-high", "--role", "redteam", "--prompt", "Check this"],
    { encoding: "utf8" }
  );
  assert.equal(dry.status, 0, dry.stderr);
  const dryObj = JSON.parse(dry.stdout);
  assert.equal(dryObj.dryRun, true);
  assert.equal(dryObj.role, "redteam");
  assert.equal(dryObj.requestedModel, "claude-opus-5-5-high");

  const blocked = spawnSync(
    process.execPath,
    [RUNNER_SCRIPT, "--dry-run", "--json", "--max-chars", "10", "--prompt", "12345678901"],
    { encoding: "utf8" }
  );
  assert.equal(blocked.status, 2);
  const blockedObj = JSON.parse(blocked.stdout);
  assert.equal(blockedObj.errorCode, "BUDGET_GUARD");

  const forced = spawnSync(
    process.execPath,
    [RUNNER_SCRIPT, "--dry-run", "--json", "--max-chars", "10", "--force", "--prompt", "12345678901"],
    { encoding: "utf8" }
  );
  assert.equal(forced.status, 0, forced.stderr);
});

test("model alias env overrides, error classification, and transcript parsing", () => {
  const aliases = getModelAliases({
    ASK_CLAUDE_SONNET_PREFIX: "claude-sonnet-6-0",
    ASK_CLAUDE_OPUS_PREFIX: "claude-opus-6-0",
  });
  assert.equal(aliases["sonnet-medium"], "claude-sonnet-6-0-medium");
  assert.equal(aliases["opus-max"], "claude-opus-6-0-max");

  assert.equal(classifyErrorMessage("HTTP 429: quota exceeded").code, "QUOTA_EXCEEDED");
  assert.equal(classifyErrorMessage("Unknown model: foo").code, "MODEL_UNAVAILABLE");
  assert.equal(classifyErrorMessage("Consultation timed out after 240s").code, "TIMEOUT");

  const parsed = parseTranscriptLines([
    JSON.stringify({
      type: "PLANNER_RESPONSE",
      model: "claude-opus-5-5-medium",
      input_tokens: 1200,
      output_tokens: 350,
      content: "Viable / No blocking issues.",
      tool_calls: [],
    }),
  ]);
  assert.equal(parsed.reply, "Viable / No blocking issues.");
  assert.equal(parsed.inputTokens, 1200);
  assert.equal(parsed.outputTokens, 350);
  assert.equal(parsed.errors.length, 0);

  const errParsed = parseTranscriptLines([
    JSON.stringify({ type: "ERROR", message: "429 Too Many Requests: quota exhausted" }),
  ]);
  assert.equal(errParsed.reply, "");
  assert.equal(errParsed.errors.length, 1);

  assert.ok(estimateTokens("hello world") > 0);
  assert.equal(parseArgs(["--role", "debug", "--force"]).role, "debug");
});

test("plugin.json and hooks.json are valid manifests", () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8"));
  const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, "hooks.json"), "utf8"));
  assert.equal(plugin.name, "ask-claude");
  assert.ok(Array.isArray(plugin.suggestedPrompts) && plugin.suggestedPrompts.length <= 3);
  assert.ok(hooks["ask-claude-oneshot"]?.PreInvocation?.length > 0);
  assert.ok(hooks["ask-claude-oneshot"]?.PreToolUse?.length > 0);
});
