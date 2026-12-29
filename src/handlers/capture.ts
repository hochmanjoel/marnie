import Fuse from "fuse.js";
import * as datastore from "../datastore";
import { extractTaskDetails } from "../claude/client";
import { sendMessage } from "../signal/client";
import { log } from "../logger";
import { setLastAction } from "../router";
import { session } from "../conversation/state";

interface ExtractedDetails {
  task: string;
  area: string | null;
  priority?: string;
  dueDate?: string | null;
  notes?: string;
}

/** Parses a free-text message into structured task fields via Claude, then persists the task. */
export async function handleCapture(message: string): Promise<void> {
  // Resume a pending duplicate-confirmation flow
  const pending = session.pendingClarification;
  if (pending?.type === "capture_duplicate") {
    session.pendingClarification = null;
    const lower = message.trim().toLowerCase();
    if (/^(yes|yeah|yep|y|add|add it|add anyway|do it|sure|ok|yea)$/i.test(lower)) {
      await addTask(pending.data.details as ExtractedDetails);
    } else {
      await sendMessage("Got it, skipping.");
    }
    return;
  }

  // Strip shorthand prefixes ("add:", "a ") so Claude gets only the task description
  const cleaned = message.replace(/^(add:\s*|add\s+|a\s+)/i, "").trim();

  let details: ExtractedDetails;
  try {
    details = await extractTaskDetails(cleaned);
  } catch (err) {
    console.error("[capture] Extraction failed:", err);
    await sendMessage("I couldn't parse that — try something like: add: call plumber, house, someday");
    return;
  }

  const duplicate = await findDuplicate(details.task);
  if (duplicate) {
    const when = duplicate.dateAdded
      ? new Date(duplicate.dateAdded).toLocaleDateString("en-US", { month: "short", day: "numeric" })
      : "earlier";
    const areaPart = duplicate.area ? ` in ${duplicate.area}` : "";
    session.pendingClarification = {
      type: "capture_duplicate",
      data: { details },
    };
    await sendMessage(
      `You already have "${duplicate.task}"${areaPart} from ${when}. Add a new one anyway?`
    );
    return;
  }

  await addTask(details);
}

/** Find an active task with a near-identical name, if any. */
async function findDuplicate(name: string) {
  const active = await datastore.getTasksByFilter({ status: ["Todo", "In Progress"] });
  if (active.length === 0) return null;
  const fuse = new Fuse(active, { keys: ["task"], threshold: 0.2, includeScore: true });
  const hit = fuse.search(name)[0];
  if (!hit) return null;
  if ((hit.score ?? 1) > 0.15) return null; // require a very strong match to prompt
  return hit.item;
}

/** Persists the extracted task, logs the event, and stores the action for undo. */
async function addTask(details: ExtractedDetails): Promise<void> {
  const task = await datastore.addTask({
    area: details.area || "",
    project: "",
    task: details.task,
    priority: (details.priority as any) || "Normal",
    dueDate: details.dueDate || "",
    status: "Todo",
    lastSuggested: "",
    dateAdded: new Date().toISOString(),
    dateCompleted: "",
    notes: details.notes || "",
  });

  log({
    eventType: "task_added",
    taskId: task.id,
    taskName: task.task,
    details: `Area: ${task.area}, Priority: ${task.priority}`,
    source: "user_message",
  });

  setLastAction({
    type: "task_added",
    taskId: task.id,
    taskName: task.task,
  });

  const areaPart = task.area ? ` to ${task.area}` : "";
  const priorityNote = task.priority !== "Normal" ? `, ${task.priority.toLowerCase()} priority` : "";
  await sendMessage(`Got it — added "${task.task}"${areaPart}${priorityNote}.`);
}
