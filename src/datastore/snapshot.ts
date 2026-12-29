/**
 * Snapshot-based change detection for the Task List sheet.
 * Saves a local JSON copy of all tasks after each mutation, then diffs against
 * the live sheet to detect manual edits made directly in Google Sheets.
 */
import type { Task } from "./types";
import { SheetsDatastore } from "./sheets";
import { dataPath } from "../utils/paths";

const SNAPSHOT_PATH = dataPath("snapshot.json");

/** Describes a single task-level change between the snapshot and the live sheet. */
export interface TaskChange {
  type: "added" | "edited" | "deleted";
  taskId: string;
  taskName: string;
  changes?: Record<string, { from: string; to: string }>;
}

// Shares the singleton SheetsDatastore created in index.ts
let sheetsRef: SheetsDatastore | null = null;

/** Inject the shared SheetsDatastore so snapshots can fetch live data. */
export function setSheets(sheets: SheetsDatastore): void {
  sheetsRef = sheets;
}

async function loadSnapshot(): Promise<Task[]> {
  const file = Bun.file(SNAPSHOT_PATH);
  if (!(await file.exists())) return [];
  try {
    return JSON.parse(await file.text());
  } catch {
    return [];
  }
}

/** Persist current task state to disk; accepts pre-fetched tasks or fetches fresh. */
export async function takeSnapshot(tasks?: Task[]): Promise<void> {
  if (!tasks && sheetsRef) {
    tasks = await sheetsRef.getAllTasks();
  }
  if (tasks) {
    await Bun.write(SNAPSHOT_PATH, JSON.stringify(tasks, null, 2));
  }
}

/** Compare the saved snapshot against the live sheet to find adds, edits, and deletes. */
export async function diffAgainstCurrent(): Promise<TaskChange[]> {
  if (!sheetsRef) return [];

  const previous = await loadSnapshot();
  const current = await sheetsRef.getAllTasks();
  const changes: TaskChange[] = [];

  const prevMap = new Map(previous.map((t) => [t.id, t]));
  const currMap = new Map(current.map((t) => [t.id, t]));

  // Detect added and edited tasks
  for (const [id, task] of currMap) {
    const prev = prevMap.get(id);
    if (!prev) {
      changes.push({ type: "added", taskId: id, taskName: task.task });
      continue;
    }
    // Check for edits
    const fieldChanges: Record<string, { from: string; to: string }> = {};
    for (const key of Object.keys(task) as (keyof Task)[]) {
      const prevVal = String(prev[key] ?? "");
      const currVal = String(task[key] ?? "");
      if (prevVal !== currVal) {
        fieldChanges[key] = { from: prevVal, to: currVal };
      }
    }
    if (Object.keys(fieldChanges).length > 0) {
      changes.push({
        type: "edited",
        taskId: id,
        taskName: task.task,
        changes: fieldChanges,
      });
    }
  }

  // Detect deleted tasks
  for (const [id, task] of prevMap) {
    if (!currMap.has(id)) {
      changes.push({ type: "deleted", taskId: id, taskName: task.task });
    }
  }

  return changes;
}
