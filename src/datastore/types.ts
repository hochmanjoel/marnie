/** Domain types for tasks and activity logging in the Google Sheet. */

export type Priority = "High" | "Normal" | "Someday";
export type Status = "Todo" | "In Progress" | "Done" | "Deferred";

/** A single row from the "Task List" sheet tab. */
export interface Task {
  id: string;
  area: string;
  project: string;
  task: string;
  priority: Priority;
  dueDate: string;
  status: Status;
  lastSuggested: string; // ISO date when the brain last surfaced this task
  dateAdded: string;
  dateCompleted: string;
  notes: string;
}

/** All trackable events written to the Activity Log sheet. */
export type EventType =
  | "task_added"
  | "task_completed"
  | "task_deferred"
  | "task_edited"
  | "task_deleted"
  | "briefing_sent"
  | "briefing_skipped"
  | "feedback_given"
  | "manual_edit_detected"
  | "undo_performed"
  | "error"
  | "unknown_event";

/** Where the event originated — bot action, user message, or direct sheet edit. */
export type EventSource =
  | "bot_initiated"
  | "user_message"
  | "manual_sheet_edit"
  | "system";

/** A single row from the "Activity Log" sheet tab. */
export interface ActivityEvent {
  timestamp: string;
  eventType: EventType;
  taskId: string;
  taskName: string;
  details: string;
  source: EventSource;
}

/** Criteria for querying tasks; all specified fields must match (AND logic). */
export interface TaskFilter {
  status?: Status | Status[];
  area?: string;
  priority?: Priority;
  hasOverdueDueDate?: boolean;
}
