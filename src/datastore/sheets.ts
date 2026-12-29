import { GoogleSpreadsheet, GoogleSpreadsheetWorksheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";
import { config } from "../config";
import type { Task, ActivityEvent, Priority, Status } from "./types";

/**
 * Promise-chain mutex to serialize Google Sheets API calls.
 * Prevents concurrent reads/writes from interleaving and corrupting data.
 */
class AsyncMutex {
  private queue: Promise<void> = Promise.resolve();

  async run<T>(fn: () => Promise<T>): Promise<T> {
    let release: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.queue;
    this.queue = next; // future callers will wait on `next`
    await prev; // wait for the previous operation to finish
    try {
      return await fn();
    } finally {
      release!();
    }
  }
}

// --- In-memory cache to reduce Sheets API calls ---

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

// Store values as literal text. Without this, Sheets runs text starting with "=" as a formula.
const LITERAL = { raw: true };

const CACHE_TTL_MS = 30_000; // 30s — short enough to catch manual edits quickly

// --- Column headers matching the Google Sheet tabs ---

const TASK_COLUMNS = [
  "ID", "Area", "Project", "Task", "Priority", "Due Date", "Status",
  "Last Suggested", "Date Added", "Date Completed", "Notes",
] as const;

const ACTIVITY_COLUMNS = [
  "Timestamp", "Event Type", "Task ID", "Task Name", "Details", "Source",
] as const;

/** Convert a Sheets row (keyed by column header) into a typed Task object. */
function rowToTask(row: Record<string, string>): Task {
  return {
    id: row["ID"] || "",
    area: row["Area"] || "",
    project: row["Project"] || "",
    task: row["Task"] || "",
    priority: (row["Priority"] as Priority) || "Normal",
    dueDate: row["Due Date"] || "",
    status: (row["Status"] as Status) || "Todo",
    lastSuggested: row["Last Suggested"] || "",
    dateAdded: row["Date Added"] || "",
    dateCompleted: row["Date Completed"] || "",
    notes: row["Notes"] || "",
  };
}

/** Convert a (partial) Task back to Sheets column-header keys. Only includes defined fields. */
function taskToRow(task: Partial<Task>): Record<string, string> {
  const row: Record<string, string> = {};
  if (task.id !== undefined) row["ID"] = task.id;
  if (task.area !== undefined) row["Area"] = task.area;
  if (task.project !== undefined) row["Project"] = task.project;
  if (task.task !== undefined) row["Task"] = task.task;
  if (task.priority !== undefined) row["Priority"] = task.priority;
  if (task.dueDate !== undefined) row["Due Date"] = task.dueDate;
  if (task.status !== undefined) row["Status"] = task.status;
  if (task.lastSuggested !== undefined) row["Last Suggested"] = task.lastSuggested;
  if (task.dateAdded !== undefined) row["Date Added"] = task.dateAdded;
  if (task.dateCompleted !== undefined) row["Date Completed"] = task.dateCompleted;
  if (task.notes !== undefined) row["Notes"] = task.notes;
  return row;
}

/**
 * CRUD interface for the Google Sheet backing Marnie's task list and activity log.
 * Uses separate mutexes for the two sheet tabs so task ops don't block logging.
 */
export class SheetsDatastore {
  private doc: GoogleSpreadsheet;
  private taskMutex = new AsyncMutex(); // serializes Task List operations
  private activityMutex = new AsyncMutex(); // serializes Activity Log operations
  private taskCache: CacheEntry<Task[]> | null = null;
  private activityCache: CacheEntry<ActivityEvent[]> | null = null;
  private initialized = false;

  constructor() {
    const auth = new JWT({
      email: config.googleServiceAccountEmail,
      key: config.googlePrivateKey,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    this.doc = new GoogleSpreadsheet(config.googleSheetId, auth);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.doc.loadInfo();
    this.initialized = true;
  }

  private getSheet(title: string): GoogleSpreadsheetWorksheet {
    const sheet = this.doc.sheetsByTitle[title];
    if (!sheet) {
      throw new Error(`Sheet tab "${title}" not found. Make sure it exists in the spreadsheet.`);
    }
    return sheet;
  }

  private invalidateTaskCache(): void {
    this.taskCache = null;
  }

  // --- Task operations ---

  async getAllTasks(): Promise<Task[]> {
    return this.taskMutex.run(async () => {
      if (this.taskCache && Date.now() < this.taskCache.expiresAt) {
        return this.taskCache.data;
      }
      await this.init();
      const sheet = this.getSheet("Task List");
      const rows = await sheet.getRows();
      const tasks = rows.map((row) => {
        const obj: Record<string, string> = {};
        for (const col of TASK_COLUMNS) {
          obj[col] = row.get(col) ?? "";
        }
        return rowToTask(obj);
      });
      this.taskCache = { data: tasks, expiresAt: Date.now() + CACHE_TTL_MS };
      return tasks;
    });
  }

  /** Assign IDs (and defaults) to rows added manually in the Sheet without an ID. */
  async autoAssignIds(): Promise<string[]> {
    return this.taskMutex.run(async () => {
      await this.init();
      const sheet = this.getSheet("Task List");
      const rows = await sheet.getRows();
      const assigned: string[] = [];

      // Collect existing IDs to avoid collisions
      const existingIds = new Set<string>();
      for (const row of rows) {
        const id = row.get("ID") ?? "";
        if (id) existingIds.add(id);
      }

      for (const row of rows) {
        const existingId = row.get("ID") ?? "";
        const taskName = row.get("Task") ?? "";
        if (!existingId && taskName) {
          let newId: string;
          do { // generate a short unique ID, retry on (unlikely) collision
            newId = crypto.randomUUID().slice(0, 8);
          } while (existingIds.has(newId));
          existingIds.add(newId);
          row.set("ID", newId);
          if (!row.get("Date Added")) {
            row.set("Date Added", new Date().toISOString());
          }
          if (!row.get("Status")) {
            row.set("Status", "Todo");
          }
          if (!row.get("Priority")) {
            row.set("Priority", "Normal");
          }
          await row.save(LITERAL);
          assigned.push(`${newId}: ${taskName}`);
        }
      }

      if (assigned.length > 0) {
        this.invalidateTaskCache();
      }
      return assigned;
    });
  }

  async getTaskById(id: string): Promise<Task | null> {
    const tasks = await this.getAllTasks();
    return tasks.find((t) => t.id === id) ?? null;
  }

  async addTaskWithId(task: Task): Promise<Task> {
    return this.taskMutex.run(async () => {
      await this.init();
      const sheet = this.getSheet("Task List");
      const rowData = taskToRow(task);
      await sheet.addRow(rowData, LITERAL);
      this.invalidateTaskCache();
      return task;
    });
  }

  async addTask(task: Omit<Task, "id">): Promise<Task> {
    return this.taskMutex.run(async () => {
      await this.init();
      const sheet = this.getSheet("Task List");
      const id = crypto.randomUUID().slice(0, 8);
      const fullTask: Task = { ...task, id };
      const rowData = taskToRow(fullTask);
      await sheet.addRow(rowData, LITERAL);
      this.invalidateTaskCache();
      return fullTask;
    });
  }

  async updateTask(id: string, changes: Partial<Task>): Promise<Task> {
    return this.taskMutex.run(async () => {
      await this.init();
      const sheet = this.getSheet("Task List");
      const rows = await sheet.getRows();
      const row = rows.find((r) => r.get("ID") === id);
      if (!row) {
        throw new Error(`Task with ID "${id}" not found`);
      }
      const updateData = taskToRow(changes);
      for (const [key, value] of Object.entries(updateData)) {
        row.set(key, value);
      }
      await row.save(LITERAL);
      this.invalidateTaskCache();
      // Return updated task
      const obj: Record<string, string> = {};
      for (const col of TASK_COLUMNS) {
        obj[col] = row.get(col) ?? "";
      }
      return rowToTask(obj);
    });
  }

  async deleteTask(id: string): Promise<void> {
    return this.taskMutex.run(async () => {
      await this.init();
      const sheet = this.getSheet("Task List");
      const rows = await sheet.getRows();
      const row = rows.find((r) => r.get("ID") === id);
      if (!row) {
        throw new Error(`Task with ID "${id}" not found`);
      }
      await row.delete();
      this.invalidateTaskCache();
    });
  }

  // --- Activity Log operations ---

  async appendActivityLog(event: ActivityEvent): Promise<void> {
    return this.activityMutex.run(async () => {
      await this.init();
      const sheet = this.getSheet("Activity Log");
      await sheet.addRow({
        Timestamp: event.timestamp,
        "Event Type": event.eventType,
        "Task ID": event.taskId,
        "Task Name": event.taskName,
        Details: event.details,
        Source: event.source,
      }, LITERAL);
      this.activityCache = null; // invalidate on write
    });
  }

  async getRecentActivity(limit: number): Promise<ActivityEvent[]> {
    return this.activityMutex.run(async () => {
      // Use cached activity if fresh (30s TTL, same as tasks)
      if (this.activityCache && Date.now() < this.activityCache.expiresAt) {
        return this.activityCache.data.slice(-limit);
      }
      await this.init();
      const sheet = this.getSheet("Activity Log");
      const rows = await sheet.getRows();
      // Return the last N events (rows are in chronological order)
      const events: ActivityEvent[] = rows.map((row) => ({
        timestamp: row.get("Timestamp") ?? "",
        eventType: row.get("Event Type") ?? "unknown_event",
        taskId: row.get("Task ID") ?? "",
        taskName: row.get("Task Name") ?? "",
        details: row.get("Details") ?? "",
        source: row.get("Source") ?? "system",
      })) as ActivityEvent[];
      this.activityCache = { data: events, expiresAt: Date.now() + CACHE_TTL_MS };
      return events.slice(-limit);
    });
  }
}
