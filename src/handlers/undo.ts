import Fuse from "fuse.js";
import * as datastore from "../datastore";
import { sendMessage } from "../signal/client";
import { log } from "../logger";
import { popLastAction, type UndoAction } from "../router";

const UNDOABLE_TYPES = ["task_added", "task_completed", "task_edited", "task_deleted"];

/** Reverses the last action. Supports plain "undo" (pops stack) or targeted undo via fuzzy task name match. */
export async function handleUndo(message: string): Promise<void> {
  const lower = message.trim().toLowerCase();

  // Simple "undo" → pop last action
  if (/^(undo|wait|not that|that was wrong|wrong one)$/i.test(lower)) {
    const action = popLastAction();
    if (!action) {
      await sendMessage("Nothing to undo — I may have restarted since your last action. You can fix it directly in the sheet.");
      return;
    }
    await reverseAction(action);
    return;
  }

  // Targeted undo — "undo the plumber one"
  const query = lower
    .replace(/^undo\s+(the\s+)?/i, "")
    .replace(/\s+(one|task|thing)$/i, "")
    .trim();

  if (!query) {
    const action = popLastAction();
    if (!action) {
      await sendMessage("Nothing to undo — I may have restarted since your last action. You can fix it directly in the sheet.");
      return;
    }
    await reverseAction(action);
    return;
  }

  // Search the undo stack for a matching action
  // Import the stack directly — we need to search without popping
  const { getUndoStack } = await import("../router");
  const stack = getUndoStack();

  if (stack.length === 0) {
    await sendMessage("Nothing to undo.");
    return;
  }

  const fuse = new Fuse(stack, {
    keys: ["taskName"],
    threshold: 0.4,
    includeScore: true,
  });

  const results = fuse.search(query);
  if (results.length === 0) {
    await sendMessage(`Couldn't find a recent action matching "${query}" to undo.`);
    return;
  }

  const match = results[0]!.item;
  // Remove it from the stack
  const { removeFromUndoStack } = await import("../router");
  removeFromUndoStack(match);
  await reverseAction(match);
}

/** Applies the inverse of a recorded action (delete what was added, restore what was completed, etc.). */
async function reverseAction(action: UndoAction): Promise<void> {
  if (!UNDOABLE_TYPES.includes(action.type)) {
    await sendMessage(`I can't undo that — "${action.type}" isn't reversible.`);
    return;
  }

  try {
    if (action.type === "task_added") {
      await datastore.deleteTask(action.taskId);
      await sendMessage(`Undone — removed "${action.taskName}".`);
    } else if (action.type === "task_completed" && action.previousState) {
      await datastore.updateTask(action.taskId, {
        status: action.previousState.status,
        dateCompleted: action.previousState.dateCompleted,
      });
      // Also delete the next-occurrence task that was auto-created for recurring items
      if (action.previousState.regeneratedTaskId) {
        try {
          await datastore.deleteTask(action.previousState.regeneratedTaskId);
        } catch {
          // Already deleted or doesn't exist — fine
        }
      }
      await sendMessage(`Undone — "${action.taskName}" restored to ${action.previousState.status}.`);
    } else if (action.type === "task_edited" && action.previousState) {
      await datastore.updateTask(action.taskId, action.previousState);
      await sendMessage(`Undone — reverted changes to "${action.taskName}".`);
    } else if (action.type === "task_deleted" && action.previousState) {
      // Re-add the deleted task with its original ID
      await datastore.addTaskWithId(action.previousState as any);
      await sendMessage(`Undone — restored "${action.taskName}".`);
    }

    log({
      eventType: "undo_performed",
      taskId: action.taskId,
      taskName: action.taskName,
      details: `Reversed: ${action.type}`,
      source: "user_message",
    });
  } catch (err) {
    console.error("[undo] Failed:", err);
    await sendMessage("Something went wrong trying to undo that. You can fix it directly in the sheet.");
  }
}
