import * as datastore from "../datastore";
import { chat } from "../claude/client";
import { sendMessage } from "../signal/client";
import { log } from "../logger";
import { session } from "../conversation/state";
import { setLastAction } from "../router";
import type { Task } from "../datastore";
import { parseTaskChanges } from "../datastore/validate";

/** Uses Claude to interpret free-text edit requests (e.g. "plumber high priority") and apply field updates. Warns before editing completed tasks. */
export async function handleEdit(message: string): Promise<void> {
  // Resume pending confirmation for edits on already-completed tasks
  const pending = session.pendingClarification;
  if (pending?.type === "edit_done_confirm") {
    session.pendingClarification = null;
    const lower = message.trim().toLowerCase();
    if (/^(yes|yeah|yep|y|ok|sure|do it)$/i.test(lower)) {
      await applyEdit(pending.data.task as Task, pending.data.changes, pending.data.confirmation);
    } else {
      await sendMessage("Ok, leaving it as is.");
    }
    return;
  }

  // Strip shorthand prefix
  const cleaned = message.trim()
    .replace(/^(e|edit)\s+/i, "")
    .trim();

  // Include completed tasks so users can fix metadata after the fact
  const allTasks = await datastore.getTasksByFilter({});

  if (allTasks.length === 0) {
    await sendMessage("No tasks to edit.");
    return;
  }

  // Ask Claude to parse what task and what changes
  const taskList = allTasks
    .map((t) => `${t.id}: "${t.task}" (status: ${t.status}, area: ${t.area || "none"}, priority: ${t.priority}, due: ${t.dueDate || "none"})`)
    .join("\n");

  const reply = await chat(
    `The user wants to edit a task. Their message: "${cleaned}"

Tasks:
${taskList}

Determine which task the user is referring to and what field(s) to change.
Respond with ONLY a JSON object:
{
  "taskId": "the matching task ID",
  "taskName": "the task name (for confirmation)",
  "changes": { "field": "new value" },
  "confirmation": "brief confirmation message"
}

Valid fields: area, priority (High/Normal/Someday), dueDate (ISO date or empty), status (Todo/In Progress/Done/Deferred), notes, task (rename)
If you can't determine the task, set taskId to null.
No markdown fencing.`,
    []
  );

  let parsed;
  try {
    const text = reply.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();
    parsed = JSON.parse(text);
  } catch {
    await sendMessage("I couldn't figure out what to change. Try something like: e plumber high priority");
    return;
  }

  if (!parsed.taskId) {
    await sendMessage("I couldn't match that to a task. Can you be more specific?");
    return;
  }

  const task = await datastore.getTaskById(parsed.taskId);
  if (!task) {
    await sendMessage("That task doesn't seem to exist anymore.");
    return;
  }

  const changes = parseTaskChanges(parsed.changes);
  if (!changes) {
    await sendMessage("I couldn't figure out a valid change. Try something like: e plumber high priority");
    return;
  }

  // Warn if task is already completed
  if (task.status === "Done") {
    session.pendingClarification = {
      type: "edit_done_confirm",
      data: { task, changes, confirmation: parsed.confirmation },
    };
    await sendMessage(`"${task.task}" is marked done. Still want to edit it?`);
    return;
  }

  await applyEdit(task, changes, parsed.confirmation);
}

/** Saves previous field values for undo, applies the changes, and confirms to the user. */
async function applyEdit(
  task: Task,
  changes: Record<string, any>,
  confirmation?: string
): Promise<void> {
  // Store previous state for undo
  const previousState: Record<string, any> = {};
  for (const key of Object.keys(changes)) {
    previousState[key] = (task as any)[key];
  }

  setLastAction({
    type: "task_edited",
    taskId: task.id,
    taskName: task.task,
    previousState,
  });

  await datastore.updateTask(task.id, changes);

  log({
    eventType: "task_edited",
    taskId: task.id,
    taskName: task.task,
    details: Object.entries(changes).map(([k, v]) => `${k}: "${v}"`).join(", "),
    source: "user_message",
  });

  await sendMessage(confirmation || `Updated "${task.task}".`);
}
