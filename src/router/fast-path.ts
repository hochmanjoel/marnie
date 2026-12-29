import type { Intent } from "./intents";
import { session } from "../conversation/state";

/**
 * Tier 1 routing: cheap regex/keyword matching before falling back to Claude.
 * Returns an intent if the message matches a known shorthand pattern, or null
 * to signal that Claude classification (Tier 2) is needed.
 */
export function fastPathMatch(message: string): Intent | null {
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();

  // "add:", "add ", "a " shorthand → capture
  if (lower.startsWith("add:") || lower.startsWith("add ") || /^a\s+\S/i.test(trimmed)) {
    return "capture";
  }

  // "c " shorthand → complete
  if (/^c\s+\S/i.test(trimmed)) {
    return "complete";
  }

  // "d ", "delete " → delete
  if (/^d\s+\S/i.test(trimmed) || lower.startsWith("delete ")) {
    return "delete";
  }

  // "e ", "edit " → edit
  if (/^e\s+\S/i.test(trimmed) || lower.startsWith("edit ")) {
    return "edit";
  }

  // "pf " → product feedback (logged separately from preferences)
  if (/^pf\s+\S/i.test(trimmed)) {
    return "product_feedback";
  }

  // "help" or "?" → cheat sheet
  if (lower === "help" || trimmed === "?") {
    return "help";
  }

  // "version" → show build version
  if (lower === "version") {
    return "version";
  }

  // "list" → list tasks
  if (lower === "list" || lower.startsWith("list ")) {
    return "list";
  }

  // Bare numbers after a briefing reference the numbered task list (e.g. "1 3" marks items 1 & 3 done)
  if (/^\d[\d\s,and]*$/i.test(trimmed) && session.getBriefingTaskIds()) {
    return "complete";
  }

  // Undo patterns
  if (/^(undo|wait|not that|that was wrong|wrong one)$/i.test(lower)) {
    return "undo";
  }

  // Sync patterns
  if (/^(done editing|just updated the sheet|finished editing|updated the sheet|check the sheet|sync|pull changes|i updated the sheet)$/i.test(lower)) {
    return "sync";
  }

  // No fast-path match — fall through to Claude
  return null;
}
