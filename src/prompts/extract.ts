import { config } from "../config";

/** Prompt Claude to extract structured task fields (name, area, priority, due date) from freeform text. */
export function buildExtractTaskPrompt(message: string): string {
  const now = new Date().toLocaleString("en-US", { timeZone: config.tz });
  return `Extract task details from the user's message. Return a JSON object with these fields:

- task: string (the task description — strip deadline references from it, but keep durations. E.g. "move car by 6pm" → "Move car", but "run for twenty minutes" stays as-is)
- area: string | null (one of: ${config.taskAreas.join(", ")} — only set if the user explicitly mentions it, otherwise null)
- priority: "High" | "Normal" | "Someday" | null (only set if the user explicitly mentions priority, otherwise null)
- dueDate: string | null (ISO 8601 datetime ONLY if the user specifies a deadline — when something must be done BY. Patterns like "by 6pm", "before 5", "in 2 minutes", "tomorrow" indicate deadlines. Patterns like "for twenty minutes", "for an hour" describe task duration, NOT deadlines — ignore those. Current time: ${now}. null if no deadline.)
- notes: string (any additional context, empty string if none)

Message: "${message}"

Respond with ONLY the JSON object, no markdown fencing.`;
}

