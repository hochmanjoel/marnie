import Fuse from "fuse.js";
import * as datastore from "../datastore";
import { sendMessage } from "../signal/client";
import { log } from "../logger";
import { session } from "../conversation/state";
import { setLastAction } from "../router";
import type { Task } from "../datastore";

/** Deletes a task after fuzzy-matching and confirmation. Always asks "yes/no" before deleting to prevent accidents. */
export async function handleDelete(message: string): Promise<void> {
  // Resume pending confirmation or selection flows
  const pending = session.pendingClarification;
  if (pending?.type === "delete_confirm") {
    session.pendingClarification = null;
    const lower = message.trim().toLowerCase();
    if (/^(yes|yeah|yep|y|ok|sure|do it)$/i.test(lower)) {
      await deleteTask(pending.data.task as Task);
    } else {
      await sendMessage("Ok, keeping it.");
    }
    return;
  }
  if (pending?.type === "delete_select") {
    session.pendingClarification = null;
    const num = parseInt(message.trim(), 10);
    const candidates = pending.data.candidates as Task[];
    if (num >= 1 && num <= candidates.length) {
      const task = candidates[num - 1]!;
      session.pendingClarification = { type: "delete_confirm", data: { task } };
      await sendMessage(`Delete "${task.task}"? (yes/no)`);
    } else {
      await sendMessage("Invalid selection. Try again or say something else.");
    }
    return;
  }

  // Strip shorthand prefixes
  const query = message.trim()
    .replace(/^(d|delete|remove|get rid of)\s+(the\s+)?/i, "")
    .replace(/\s+(one|task|thing)$/i, "")
    .trim();

  const activeTasks = await datastore.getTasksByFilter({ status: ["Todo", "In Progress"] });

  if (activeTasks.length === 0) {
    await sendMessage("No active tasks to delete.");
    return;
  }

  const fuse = new Fuse(activeTasks, {
    keys: ["task"],
    threshold: 0.4,
    includeScore: true,
  });

  const results = fuse.search(query);

  if (results.length === 0) {
    await sendMessage(`Couldn't find a task matching "${query}".`);
    return;
  }

  if (results.length === 1 || (results[0]!.score ?? 1) < 0.2) {
    const task = results[0]!.item;
    session.pendingClarification = {
      type: "delete_confirm",
      data: { task },
    };
    await sendMessage(`Delete "${task.task}"? (yes/no)`);
    return;
  }

  // Ambiguous — set pending state so numbered reply routes back here
  const top = results.slice(0, 3);
  const candidates = top.map((r) => r.item);
  session.pendingClarification = {
    type: "delete_select",
    data: { candidates },
  };
  const options = candidates.map((t, i) => `${i + 1}. ${t.task} (${t.area})`).join("\n");
  await sendMessage(`Which one do you want to delete?\n${options}`);
}

/** Snapshots the full task state for undo, then removes the task from the datastore. */
async function deleteTask(task: Task): Promise<void> {
  // Store full task state so undo can re-create it exactly
  setLastAction({
    type: "task_deleted",
    taskId: task.id,
    taskName: task.task,
    previousState: { ...task },
  });

  await datastore.deleteTask(task.id);

  log({
    eventType: "task_deleted",
    taskId: task.id,
    taskName: task.task,
    details: `Area: ${task.area}`,
    source: "user_message",
  });

  await sendMessage(`Deleted "${task.task}".`);
}
