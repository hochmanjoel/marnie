import type { Task } from "../datastore";
import { config } from "../config";
import { formatDate } from "../utils/format";

/** Build the daily morning briefing prompt — selects and prioritizes tasks for the user's day. */
export function buildBriefingPrompt(tasks: Task[], memory: string): string {
  const now = new Date().toLocaleString("en-US", {
    timeZone: config.tz,
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  // [id:xxx] prefix lets Claude return a stable numbered→ID mapping in numberedTaskIds.
  const dayMs = 24 * 60 * 60 * 1000;
  const taskList = tasks.map((t) => {
    const parts = [`[id:${t.id}] "${t.task}"`];
    if (t.area) parts.push(`(${t.area})`);
    if (t.dueDate) parts.push(`— due ${formatDate(t.dueDate)}`);
    if (t.priority === "High") parts.push("— HIGH");
    if (t.priority === "Someday") parts.push("— Someday");
    if (t.lastSuggested) {
      const daysAgo = Math.floor((Date.now() - new Date(t.lastSuggested).getTime()) / dayMs);
      parts.push(`— last shown ${daysAgo}d ago`);
    } else {
      parts.push("— never shown");
    }
    if (t.notes) parts.push(`— note: ${t.notes}`);
    return parts.join(" ");
  }).join("\n");

  return `Generate the user's morning briefing for ${now}.

Active tasks (each prefixed with its ID):
${taskList}

The user's preferences and patterns:
${memory}

Selection rules — follow exactly:

TIER 1 (must-surface, no cap): include EVERY task that is overdue, due today, due tomorrow, or marked HIGH. If a task qualifies on multiple grounds, list it once. These cannot be dropped, no matter how many there are.

TIER 2 (only if Tier 1 has fewer than 3 items — fill up to a total of 3):
- Pick from the remaining tasks (those not already in Tier 1).
- Prefer short, concrete, quick-win tasks over vague or large ones.
- Deprioritize — do not exclude — any task whose "last shown" is under 3 days. Pick less-recently-shown tasks when possible; only fall back to recent ones if nothing else fits.
- Treat "In Progress" and "Todo" the same.
- Do NOT pad with "Someday" tasks just to hit 3. If the Normal pool is empty or weak, send 1 or 2 — better than diluting.
- Stop at 3 total items overall. Never exceed it via Tier 2.

Other rules:
- The user's preferences/patterns above apply to Tier 2 only. Tier 1 always wins — a HIGH task overrides any pattern.
- No "Also on your radar" or secondary section.
- Number each task so the user can reply with numbers to mark done.
- Keep it conversational and concise — this is a text message, not an email.

Respond with ONLY a JSON object, no prose or markdown fencing outside it:
{
  "text": "<the full briefing message the user will see, including the numbered items>",
  "numberedTaskIds": ["<id of item #1>", "<id of item #2>", ...]
}

Rules for numberedTaskIds:
- The array must list the task IDs in the exact order the numbered items appear in "text" (#1 first, #2 second, etc.)
- Use only IDs that appeared in the task list above — do not invent IDs
- If "text" has no numbered items, return an empty array`;
}
