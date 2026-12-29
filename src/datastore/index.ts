/**
 * Public datastore API — wraps SheetsDatastore with snapshot tracking.
 * All mutations take a background snapshot so manual-edit detection stays current.
 */
import { SheetsDatastore } from "./sheets";
import { setSheets, takeSnapshot, diffAgainstCurrent } from "./snapshot";
import type { Task, ActivityEvent, TaskFilter, Status } from "./types";
export type { TaskChange } from "./snapshot";

export type { Task, ActivityEvent, TaskFilter };
export type { Priority, Status, EventType, EventSource } from "./types";

const sheets = new SheetsDatastore();

/** Initialize Sheets connection and capture baseline snapshot for change detection. */
export async function init(): Promise<void> {
  await sheets.init();
  setSheets(sheets);
  await takeSnapshot();
}

export { takeSnapshot, diffAgainstCurrent };

export async function getTaskById(id: string): Promise<Task | null> {
  return sheets.getTaskById(id);
}

/** Return tasks matching all criteria in `filter` (AND logic, client-side). */
export async function getTasksByFilter(filter: TaskFilter): Promise<Task[]> {
  const all = await sheets.getAllTasks();
  return all.filter((task) => {
    if (filter.status) {
      const statuses = Array.isArray(filter.status) ? filter.status : [filter.status];
      if (!statuses.includes(task.status as Status)) return false;
    }
    if (filter.area && task.area !== filter.area) return false;
    if (filter.priority && task.priority !== filter.priority) return false;
    if (filter.hasOverdueDueDate) {
      if (!task.dueDate) return false;
      if (new Date(task.dueDate) >= new Date()) return false;
    }
    return true;
  });
}

export async function addTaskWithId(task: Task): Promise<Task> {
  const result = await sheets.addTaskWithId(task);
  takeSnapshot().catch(() => {});
  return result;
}

export async function addTask(task: Omit<Task, "id">): Promise<Task> {
  const result = await sheets.addTask(task);
  takeSnapshot().catch(() => {}); // background snapshot
  return result;
}

export async function updateTask(id: string, changes: Partial<Task>): Promise<Task> {
  const result = await sheets.updateTask(id, changes);
  takeSnapshot().catch(() => {}); // background snapshot
  return result;
}

export async function deleteTask(id: string): Promise<void> {
  await sheets.deleteTask(id);
  takeSnapshot().catch(() => {}); // background snapshot
}

export async function autoAssignIds(): Promise<string[]> {
  return sheets.autoAssignIds();
}

export async function appendActivityLog(event: ActivityEvent): Promise<void> {
  return sheets.appendActivityLog(event);
}

export async function getRecentActivity(limit: number): Promise<ActivityEvent[]> {
  return sheets.getRecentActivity(limit);
}
