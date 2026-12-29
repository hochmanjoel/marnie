import { sendMessage } from "../signal/client";
import { dataPath } from "../utils/paths";

const QUEUE_PATH = dataPath("queue.json");

/** Persisted failed-write record, replayed when connectivity is restored. */
interface QueuedAction {
  id: string;
  fn: string; // handler name (e.g. "appendRow") used to look up the function at replay time
  args: any[];
  createdAt: string;
  retries: number;
}

// --- Retry with exponential backoff ---

interface RetryOptions {
  retries?: number;
  delays?: number[]; // ms per attempt
  onPermanentError?: (err: any) => Promise<void>;
}

const SHEETS_DELAYS = [1000, 2000, 4000]; // fast backoff for Sheets quota errors
const CLAUDE_DELAYS = [5000, 15000, 30000]; // longer backoff for Claude rate limits / overload

/** Rate limits, overload, and network errors are worth retrying. */
function isTransient(err: any): boolean {
  const status = err?.status ?? err?.code;
  return status === 429 || status === 503 || status === 529 || status === "ECONNRESET" || status === "ETIMEDOUT";
}

/** Auth errors won't resolve on retry — fail fast and alert the user. */
function isPermanent(err: any): boolean {
  const status = err?.status;
  return status === 401 || status === 403;
}

/** Retry a function with exponential backoff; skips retry for permanent (auth) errors. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: RetryOptions = {}
): Promise<T> {
  const delays = opts.delays ?? SHEETS_DELAYS;
  const retries = opts.retries ?? delays.length;

  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err: any) {
      if (isPermanent(err)) {
        if (opts.onPermanentError) {
          await opts.onPermanentError(err);
        }
        throw err;
      }
      if (!isTransient(err) || i === retries) throw err;
      const delay = delays[i] ?? delays[delays.length - 1];
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw new Error("unreachable");
}

export { SHEETS_DELAYS, CLAUDE_DELAYS };

// --- Local queue for failed writes ---

async function loadQueue(): Promise<QueuedAction[]> {
  const file = Bun.file(QUEUE_PATH);
  if (!(await file.exists())) return [];
  try {
    return JSON.parse(await file.text());
  } catch {
    return [];
  }
}

async function saveQueue(queue: QueuedAction[]): Promise<void> {
  await Bun.write(QUEUE_PATH, JSON.stringify(queue, null, 2));
}

/** Persist a failed action to disk so it can be replayed later (e.g. after network recovery). */
export async function enqueue(fnName: string, args: any[]): Promise<void> {
  const queue = await loadQueue();
  queue.push({
    id: crypto.randomUUID().slice(0, 8),
    fn: fnName,
    args,
    createdAt: new Date().toISOString(),
    retries: 0,
  });
  await saveQueue(queue);
}

export async function getQueueSize(): Promise<number> {
  const queue = await loadQueue();
  return queue.length;
}

// --- User notification ---

/** Send an error/warning to the user via Signal; swallows failures to avoid cascading errors. */
export async function notifyUser(message: string): Promise<void> {
  try {
    await sendMessage(`⚠️ ${message}`);
  } catch {
    console.error("[errors] Failed to notify user:", message);
  }
}
