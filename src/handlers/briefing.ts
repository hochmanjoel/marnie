import * as datastore from "../datastore";
import { readMemory } from "../memory";
import { chat } from "../claude/client";
import { sendMessage } from "../signal/client";
import { log } from "../logger";
import { session } from "../conversation/state";
import { buildBriefingPrompt } from "../prompts/briefing";
import { proactiveSync } from "./sync";

/** Extract and validate the JSON envelope Claude returns for the briefing. */
function parseBriefingResponse(
  raw: string
): { text: string; numberedTaskIds: string[] } | null {
  const stripped = raw
    .replace(/^```(?:json)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripped);
  } catch {
    return null;
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof (parsed as any).text !== "string" ||
    !Array.isArray((parsed as any).numberedTaskIds) ||
    !(parsed as any).numberedTaskIds.every((id: unknown) => typeof id === "string")
  ) {
    return null;
  }
  return parsed as { text: string; numberedTaskIds: string[] };
}

/** Generates and sends the daily morning briefing: syncs the sheet, asks Claude to prioritize tasks. */
export async function sendBriefing(): Promise<void> {
  try {
    // Proactive sync — detect manual sheet edits before generating briefing
    const syncSummary = await proactiveSync();
    if (syncSummary) {
      await sendMessage(syncSummary);
    }

    // Fetch active tasks
    const tasks = await datastore.getTasksByFilter({
      status: ["Todo", "In Progress"],
    });

    if (tasks.length === 0) {
      await sendMessage("Good morning! Your task list is clear — nothing pending.");
      log({ eventType: "briefing_sent", details: "No active tasks", source: "bot_initiated" });
      return;
    }

    const memory = await readMemory();
    const prompt = buildBriefingPrompt(tasks, memory);

    let rawResponse: string;
    try {
      rawResponse = await chat(prompt, [], 2048);
    } catch (err) {
      console.error("[briefing] Claude failed:", err);
      await sendMessage(
        "Claude API is currently unavailable — skipping today's briefing. Your task list is up to date in the sheet."
      );
      log({
        eventType: "briefing_skipped",
        details: `Claude API error: ${err}`,
        source: "system",
      });
      return;
    }

    const parsed = parseBriefingResponse(rawResponse);
    if (!parsed) {
      console.error(`[briefing] Could not parse Claude response (${rawResponse.length} chars)`);
      await sendMessage(
        "Something went wrong formatting your briefing. Your task list is up to date in the sheet."
      );
      log({
        eventType: "briefing_skipped",
        details: `Parse failure: ${rawResponse.slice(0, 200)}`,
        source: "system",
      });
      return;
    }

    // Keep only IDs that actually exist in the active task set (guards against hallucinations)
    const validIds = new Set(tasks.map((t) => t.id));
    const briefingTaskIds = parsed.numberedTaskIds.filter((id) => validIds.has(id));
    session.setBriefingTasks(briefingTaskIds);

    // Send the briefing immediately — Sheets bookkeeping happens after
    await sendMessage(parsed.text);

    // Background: stamp lastSuggested for surfaced tasks
    (async () => {
      try {
        const now = new Date().toISOString();
        for (const id of briefingTaskIds) {
          await datastore.updateTask(id, { lastSuggested: now });
        }
      } catch (err) {
        console.error("[briefing] Post-send bookkeeping failed:", err);
      }
    })();

    log({
      eventType: "briefing_sent",
      details: `${briefingTaskIds.length} tasks numbered`,
      source: "bot_initiated",
    });
  } catch (err) {
    console.error("[briefing] Failed:", err);
    await sendMessage(
      "Something went wrong generating your briefing. Your task list is up to date in the sheet."
    );
    log({
      eventType: "briefing_skipped",
      details: `Error: ${err}`,
      source: "system",
    });
  }
}

/** Sends a weekly Sunday nudge to review and reprioritize the task list. */
export async function sendGroomingReminder(): Promise<void> {
  const recent = session.getRecentMessages();
  const isActiveConversation =
    recent.length > 0 &&
    Date.now() - recent[recent.length - 1]!.timestamp < 5 * 60 * 1000;

  let message = "Hey — Sunday reminder to open the sheet and do a quick review. Reprioritize, clean up anything stale, and knock out any quick wins.";
  if (isActiveConversation) {
    message = "Quick interruption: " + message + " (Back to what we were discussing...)";
  }

  await sendMessage(message);
  log({
    eventType: "unknown_event",
    details: "Sunday grooming reminder sent",
    source: "bot_initiated",
  });
}
