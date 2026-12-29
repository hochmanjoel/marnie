import * as datastore from "../datastore";
import type { EventType, EventSource, ActivityEvent } from "../datastore";

const MAX_LOG_RETRIES = 5;

interface LogEntry {
  eventType: EventType;
  taskId?: string;
  taskName?: string;
  details?: string;
  source: EventSource;
  _retries?: number;
}

// Buffer log entries in memory and flush sequentially to avoid Google Sheets race conditions
let queue: LogEntry[] = [];
let draining = false;

/** Writes queued entries to the datastore one at a time; retries on failure after 5s. */
async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (queue.length > 0) {
      const entry = queue.shift()!;
      const event: ActivityEvent = {
        timestamp: new Date().toISOString(),
        eventType: entry.eventType,
        taskId: entry.taskId ?? "",
        taskName: entry.taskName ?? "",
        details: entry.details ?? "",
        source: entry.source,
      };
      try {
        await datastore.appendActivityLog(event);
      } catch (err) {
        entry._retries = (entry._retries ?? 0) + 1;
        if (entry._retries >= MAX_LOG_RETRIES) {
          console.error(`[logger] Dropping log entry after ${MAX_LOG_RETRIES} failures:`, entry.eventType, err);
        } else {
          console.error(`[logger] Retry ${entry._retries}/${MAX_LOG_RETRIES}:`, err);
          queue.unshift(entry);
          setTimeout(() => drain(), 5000);
        }
        break;
      }
    }
  } finally {
    draining = false;
  }
}

/** Enqueue an activity event for async persistence — returns immediately. */
export function log(entry: LogEntry): void {
  queue.push(entry);
  drain();
}

/** Wait for all pending log writes to complete (used during shutdown). */
export async function flush(): Promise<void> {
  await drain();
}

export function pendingCount(): number {
  return queue.length;
}
