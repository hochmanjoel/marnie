import Fuse from "fuse.js";
import * as datastore from "../datastore";
import { sendMessage } from "../signal/client";
import { log } from "../logger";
import { session } from "../conversation/state";
import { setLastAction } from "../router";
import type { Task } from "../datastore";

/**
 * Marks tasks as done. Supports three flows:
 * 1. Numbered references from the daily briefing (e.g. "1, 3")
 * 2. Fuzzy name matching against active tasks
 * 3. Spontaneous completion — logs a task that wasn't on the list
 */
export async function handleComplete(message: string): Promise<void> {
  // Resume a pending clarification flow before trying fresh matching
  const pending = session.pendingClarification;
  if (pending?.type === "spontaneous_complete") {
    session.pendingClarification = null;
    const lower = message.trim().toLowerCase();
    if (/^(sure|yes|yeah|yep|y|ok|yea|do it)$/i.test(lower)) {
      await logSpontaneous(pending.data.taskName);
    } else {
      await sendMessage("Got it, skipping.");
    }
    return;
  }
  if (pending?.type === "complete_select") {
    session.pendingClarification = null;
    const num = parseInt(message.trim(), 10);
    const candidates = pending.data.candidates as Task[];
    const selected = candidates[num - 1];
    if (num >= 1 && num <= candidates.length && selected) {
      await completeTask(selected);
    } else {
      await sendMessage("Invalid selection. Try again or say something else.");
    }
    return;
  }

  const trimmed = message.trim();

  // Try numbered completion first
  const numbers = parseNumbers(trimmed);
  const briefingIds = session.getBriefingTaskIds();

  if (numbers.length > 0 && briefingIds) {
    await completeByNumbers(numbers, briefingIds);
    return;
  }

  // Try fuzzy match against active tasks
  const activeTasks = await datastore.getTasksByFilter({ status: ["Todo", "In Progress"] });

  if (activeTasks.length === 0) {
    await sendMessage("You don't have any active tasks to complete.");
    return;
  }

  const fuse = new Fuse(activeTasks, {
    keys: ["task"],
    threshold: 0.4,
    includeScore: true,
  });

  // Strip shorthand and common prefixes/suffixes to get the task reference
  const query = trimmed
    .replace(/^c\s+/i, "")
    .replace(/^(done with|finished|completed|knocked out|did)\s+(the\s+)?/i, "")
    .replace(/\s+(one|task|thing)$/i, "")
    .replace(/\s+(done|finished|completed)$/i, "")
    .trim();

  const results = fuse.search(query);

  if (results.length === 0) {
    // Spontaneous completion — no matching task exists
    await handleSpontaneous(query);
    return;
  }

  if (results.length === 1 || (results[0]!.score ?? 1) < 0.2) {
    // Strong match
    await completeTask(results[0]!.item);
    return;
  }

  // Ambiguous — set pending state so numbered reply routes back here
  const top = results.slice(0, 3);
  const candidates = top.map((r) => r.item);
  session.pendingClarification = {
    type: "complete_select",
    data: { candidates },
  };
  const options = candidates.map((t, i) => `${i + 1}. ${t.task} (${t.area})`).join("\n");
  await sendMessage(`Which one?\n${options}`);
}

/** Extracts positive integers from natural-language lists like "1, 3 and 5". */
function parseNumbers(text: string): number[] {
  const cleaned = text.replace(/and/gi, " ").replace(/,/g, " ");
  const nums = cleaned.split(/\s+/).map(Number).filter((n) => !isNaN(n) && n > 0);
  return nums;
}

/** Completes tasks by their position in the most recent daily briefing list. */
async function completeByNumbers(numbers: number[], briefingIds: string[]): Promise<void> {
  const completed: string[] = [];
  const notFound: number[] = [];

  for (const num of numbers) {
    const index = num - 1;
    if (index < 0 || index >= briefingIds.length) {
      notFound.push(num);
      continue;
    }
    const taskId = briefingIds[index]!;
    const task = await datastore.getTaskById(taskId);
    if (!task) {
      notFound.push(num);
      continue;
    }
    await markDone(task);
    completed.push(task.task);
  }

  const parts: string[] = [];
  if (completed.length === 1) {
    parts.push(`Done — "${completed[0]}" marked complete.`);
  } else if (completed.length > 1) {
    parts.push(`Done — marked ${completed.length} tasks complete: ${completed.join(", ")}.`);
  }
  if (notFound.length > 0) {
    parts.push(`Couldn't find task(s) #${notFound.join(", #")}.`);
  }
  await sendMessage(parts.join(" "));
}

async function completeTask(task: Task): Promise<void> {
  await markDone(task);
  await sendMessage(`Done — "${task.task}" marked complete.`);
}

/** Updates task status to Done and stores undo state. */
async function markDone(task: Task): Promise<void> {
  const previousState = { status: task.status, dateCompleted: task.dateCompleted };

  await datastore.updateTask(task.id, {
    status: "Done",
    dateCompleted: new Date().toISOString(),
  });

  log({
    eventType: "task_completed",
    taskId: task.id,
    taskName: task.task,
    details: `Area: ${task.area}`,
    source: "user_message",
  });

  setLastAction({
    type: "task_completed",
    taskId: task.id,
    taskName: task.task,
    previousState,
  });
}

/** Prompts the user to confirm logging a task that doesn't exist on their list. */
async function handleSpontaneous(taskName: string): Promise<void> {
  session.pendingClarification = {
    type: "spontaneous_complete",
    data: { taskName },
  };
  await sendMessage(`"${taskName}" isn't on your list — want me to add it and mark it done?`);
}

/** Creates a task pre-marked as Done so completed work is tracked even if it was never planned. */
async function logSpontaneous(taskName: string): Promise<void> {
  const now = new Date().toISOString();
  const task = await datastore.addTask({
    area: "",
    project: "",
    task: taskName,
    priority: "Normal",
    dueDate: "",
    status: "Done",
    lastSuggested: "",
    dateAdded: now,
    dateCompleted: now,
    notes: "Logged retroactively",
  });

  log({
    eventType: "task_completed",
    taskId: task.id,
    taskName: task.task,
    details: "Spontaneous completion — logged retroactively",
    source: "user_message",
  });

  await sendMessage(`Logged "${task.task}" as done.`);
}
