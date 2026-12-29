import type { Message } from "../conversation/state";

/**
 * Build the intent-classification prompt (Tier 2 routing).
 * Includes recent conversation context so Claude can disambiguate
 * messages like "done" that depend on what was discussed before.
 */
export function buildClassifyPrompt(
  message: string,
  recentMessages: Message[]
): string {
  // Last 5 messages give Claude enough context without bloating the prompt
  const contextLines = recentMessages
    .slice(-5)
    .map((m) => `${m.role}: ${m.text}`)
    .join("\n");

  return `Classify the intent of the user's latest message. Consider the conversation context.

Recent conversation:
${contextLines || "(no recent messages)"}

Latest message: "${message}"

Possible intents:
- capture: the user wants to add a new task (e.g. "add: call plumber", "I need to clean out the shed", "buy milk")
- complete: the user is marking a task as done (e.g. "done with the plumber thing", "finished the quick ones", a number referencing a briefing item)
- feedback: the user is giving you a behavioral instruction (e.g. "stop suggesting chores in the evening", "don't remind me about X")
- list: the user wants to see their tasks (e.g. "list", "show my tasks", "list health", "what's on my list")
- edit: the user wants to change details of an existing task (e.g. "change plumber to high priority", "move groceries to Health", "update the plumber notes")
- delete: the user wants to remove a task from the list entirely (e.g. "delete the plumber task", "remove buy milk", "get rid of that one")
- undo: the user wants to reverse a recent action (e.g. "undo", "wait not that one", "that was wrong")
- sync: the user edited the Google Sheet and wants you to detect changes (e.g. "done editing", "just updated the sheet")
- conversation: General conversation, questions, or anything that doesn't fit above (e.g. "how's my week looking?", "good morning")

Respond with ONLY the intent name, nothing else.`;
}
