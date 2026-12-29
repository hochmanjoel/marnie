import type { Intent } from "./intents";
import { fastPathMatch } from "./fast-path";
import { classifyIntent } from "../claude/client";
import { session } from "../conversation/state";
import { sendMessage } from "../signal/client";
import { log } from "../logger";

/** Snapshot of a user action so it can be reversed via the "undo" intent. */
export interface UndoAction {
  type: string;
  taskId: string;
  taskName: string;
  previousState?: Record<string, any>;
}

// Bounded LIFO stack so old undo entries don't accumulate indefinitely
const undoStack: UndoAction[] = [];
const MAX_UNDO = 10;

/** Push an action onto the undo stack, evicting the oldest if at capacity. */
export function setLastAction(action: UndoAction): void {
  undoStack.push(action);
  if (undoStack.length > MAX_UNDO) {
    undoStack.shift();
  }
}

export function popLastAction(): UndoAction | null {
  return undoStack.pop() ?? null;
}

export function getUndoStack(): UndoAction[] {
  return [...undoStack];
}

export function removeFromUndoStack(action: UndoAction): void {
  const idx = undoStack.indexOf(action);
  if (idx !== -1) undoStack.splice(idx, 1);
}

// Dispatch table: starts with stubs, real handlers registered via setHandler() as features land
const handlers: Record<Intent, (message: string) => Promise<void>> = {
  capture: stub("capture", "I'd add that task for you (capture handler not built yet)."),
  complete: stub("complete", "I'd mark that done for you (complete handler not built yet)."),
  feedback: stub("feedback", "I'd save that preference (feedback handler not built yet)."),
  list: stub("list", "I'd list your tasks (list handler not built yet)."),
  edit: stub("edit", "I'd edit that task (edit handler not built yet)."),
  delete: stub("delete", "I'd delete that task (delete handler not built yet)."),
  product_feedback: stub("product_feedback", "I'd log that product feedback (handler not built yet)."),
  undo: stub("undo", "I'd undo that (undo handler not built yet)."),
  sync: stub("sync", "I'd check for sheet changes (sync handler not built yet)."),
  help: stub("help", "I'd show help (handler not built yet)."),
  version: stub("version", "I'd show the version (handler not built yet)."),
  conversation: stub("conversation", "I'd chat about that (conversation handler not built yet)."),
};

function stub(intent: Intent, reply: string) {
  return async (message: string) => {
    log({
      eventType: "unknown_event",
      details: `Intent: ${intent} | Message: ${message}`,
      source: "user_message",
    });
    await sendMessage(reply);
  };
}

/**
 * Main message entry point. Routes through three tiers:
 * 0) pending clarification — continue an in-progress multi-turn flow
 * 1) fast-path regex — cheap pattern matching for common shorthands
 * 2) Claude classification — LLM fallback for ambiguous messages
 */
export async function routeMessage(message: string): Promise<void> {
  session.addMessage("user", message);

  // Tier 0: pending clarification — route back to the handler that asked
  if (session.pendingClarification) {
    const clarType = session.pendingClarification.type;
    console.log(`[router] clarification (${message.length} chars) → ${clarType}`);
    if (clarType === "spontaneous_complete" || clarType === "complete_select") {
      await handlers.complete(message);
      session.addMessage("assistant", "[complete]");
      return;
    }
    if (clarType === "delete_confirm" || clarType === "delete_select") {
      await handlers.delete(message);
      session.addMessage("assistant", "[delete]");
      return;
    }
    if (clarType === "edit_done_confirm") {
      await handlers.edit(message);
      session.addMessage("assistant", "[edit]");
      return;
    }
    if (clarType === "capture_duplicate") {
      await handlers.capture(message);
      session.addMessage("assistant", "[capture]");
      return;
    }
    // Clear unknown pending state
    session.pendingClarification = null;
  }

  // Tier 1: fast-path pattern matching
  let intent = fastPathMatch(message);
  let source = "fast-path";

  // Tier 2: Claude classification
  if (!intent) {
    try {
      intent = await classifyIntent(message, session.getRecentMessages());
      source = "claude";
    } catch (err) {
      console.error("[router] Claude classification failed:", err);
      await sendMessage(
        "I'm having trouble processing that right now — I've saved your message and will handle it as soon as I can."
      );
      log({
        eventType: "error",
        details: `Claude classification failed: ${err}`,
        source: "system",
      });
      return;
    }
  }

  console.log(`[router] ${source} (${message.length} chars) → ${intent}`);

  const handler = handlers[intent];
  await handler(message);

  session.addMessage("assistant", `[${intent}]`);
}

/** Replace a stub handler with a real implementation (called during feature bootstrap). */
export function setHandler(intent: Intent, fn: (message: string) => Promise<void>): void {
  handlers[intent] = fn;
}
