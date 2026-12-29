import type { Priority, Status, Task } from "./types";

const PRIORITIES: Priority[] = ["High", "Normal", "Someday"];
const STATUSES: Status[] = ["Todo", "In Progress", "Done", "Deferred"];
const TEXT_FIELDS = ["area", "notes", "task"] as const;

/**
 * Validate task changes proposed by Claude. Returns null if any field is
 * unknown or has an invalid value, so a bad reply never partly applies.
 */
export function parseTaskChanges(raw: unknown): Partial<Task> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const changes: Partial<Task> = {};
  for (const [field, value] of Object.entries(raw)) {
    if (typeof value !== "string") return null;

    if (field === "priority") {
      if (!PRIORITIES.includes(value as Priority)) return null;
      changes.priority = value as Priority;
    } else if (field === "status") {
      if (!STATUSES.includes(value as Status)) return null;
      changes.status = value as Status;
    } else if (field === "dueDate") {
      if (value !== "" && isNaN(Date.parse(value))) return null;
      changes.dueDate = value;
    } else if (TEXT_FIELDS.includes(field as (typeof TEXT_FIELDS)[number])) {
      if (field === "task" && !value.trim()) return null;
      changes[field as (typeof TEXT_FIELDS)[number]] = value;
    } else {
      return null;
    }
  }
  return Object.keys(changes).length > 0 ? changes : null;
}
