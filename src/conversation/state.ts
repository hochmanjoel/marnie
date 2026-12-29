export interface Message {
  role: "user" | "assistant";
  text: string;
  timestamp: number;
}

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // clear context after 30min gap so stale state doesn't confuse the brain
const MAX_MESSAGES = 20; // sliding window — keeps Claude context size bounded

/** Tracks an unresolved follow-up question so the next message can resume the right handler. */
export interface PendingClarification {
  type: string;
  data: Record<string, any>;
}

/** In-memory conversation state for a single user. Resets after inactivity timeout. */
class Session {
  messages: Message[] = [];
  briefingTaskIds: string[] = []; // ordered task IDs from last briefing, enabling "#2 done" shorthand
  pendingClarification: PendingClarification | null = null;

  addMessage(role: "user" | "assistant", text: string): void {
    this.pruneIfStale();
    this.messages.push({ role, text, timestamp: Date.now() });
    if (this.messages.length > MAX_MESSAGES) {
      this.messages = this.messages.slice(-MAX_MESSAGES);
    }
  }

  getRecentMessages(): Message[] {
    this.pruneIfStale();
    return [...this.messages];
  }

  setBriefingTasks(taskIds: string[]): void {
    this.briefingTaskIds = taskIds;
  }

  getBriefingTaskIds(): string[] | null {
    // Numbers stay valid until a new briefing replaces them
    if (this.briefingTaskIds.length === 0) return null;
    return this.briefingTaskIds;
  }

  /** Wipe conversation if the user has been inactive too long. */
  private pruneIfStale(): void {
    if (this.messages.length === 0) return;
    const last = this.messages[this.messages.length - 1]!;
    if (Date.now() - last.timestamp > INACTIVITY_TIMEOUT_MS) {
      this.messages = [];
      this.pendingClarification = null;
    }
  }
}

// Single-user bot — one session
export const session = new Session();
