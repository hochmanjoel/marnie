import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config";
import { readMemory } from "../memory";
import { buildSystemPrompt } from "../prompts/system";
import { buildClassifyPrompt } from "../prompts/classify";
import { buildExtractTaskPrompt } from "../prompts/extract";
import { withRetry, CLAUDE_DELAYS } from "../errors";
import type { Intent } from "../router/intents";
import type { Message } from "../conversation/state";

const client = new Anthropic({ apiKey: config.anthropicApiKey });
// Sonnet balances cost/speed for the high-frequency classify & extract calls
const MODEL = "claude-sonnet-4-6";

const VALID_INTENTS: Intent[] = [
  "capture", "complete", "feedback",
  "list", "edit", "delete", "undo", "sync",
  "help", "version", "conversation",
];

const retryOpts = { delays: CLAUDE_DELAYS };

/** Send a conversational message to Claude with full system prompt + recent history. */
export async function chat(
  userMessage: string,
  history: Message[],
  maxTokens: number = 300
): Promise<string> {
  const memory = await readMemory();
  const systemPrompt = buildSystemPrompt(memory);

  const messages = [
    ...history.slice(-10).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.text,
    })),
    { role: "user" as const, content: userMessage },
  ];

  const response = await withRetry(() =>
    client.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages,
    }),
    retryOpts
  );

  const block = response.content[0]!;
  return block.type === "text" ? block.text : "";
}

/** Ask Claude to classify a message into one of the known intents (Tier 2 routing). */
export async function classifyIntent(
  message: string,
  recentMessages: Message[]
): Promise<Intent> {
  const prompt = buildClassifyPrompt(message, recentMessages);

  const response = await withRetry(() =>
    client.messages.create({
      model: MODEL,
      max_tokens: 20,
      messages: [{ role: "user", content: prompt }],
    }),
    retryOpts
  );

  const block = response.content[0]!;
  const raw = (block.type === "text" ? block.text : "").trim().toLowerCase();
  if (VALID_INTENTS.includes(raw as Intent)) {
    return raw as Intent;
  }
  // Default to conversation for unrecognized responses — safe fallback
  return "conversation";
}

/** Extract structured task fields from freeform text via Claude (used by capture handler). */
export async function extractTaskDetails(
  message: string
): Promise<{
  task: string;
  area: string | null;
  priority: "High" | "Normal" | "Someday";
  dueDate: string | null;
  notes: string;
}> {
  const prompt = buildExtractTaskPrompt(message);

  const response = await withRetry(() =>
    client.messages.create({
      model: MODEL,
      max_tokens: 200,
      messages: [{ role: "user", content: prompt }],
    }),
    retryOpts
  );

  const block = response.content[0]!;
  let text = block.type === "text" ? block.text : "{}";
  // Strip markdown fencing if present
  text = text.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Failed to parse task details from Claude (${text.length} chars)`);
  }
}

