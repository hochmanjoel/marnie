import { diffAgainstCurrent, takeSnapshot, autoAssignIds } from "../datastore";
import type { TaskChange } from "../datastore";
import { sendMessage } from "../signal/client";
import { log } from "../logger";

/** User-triggered sync: diffs the live Google Sheet against the last snapshot, reports changes, and takes a fresh snapshot. */
export async function handleSync(_message: string): Promise<void> {
  try {
    // Rows added directly in the sheet lack IDs; assign them before diffing so they can be tracked
    const assigned = await autoAssignIds();
    if (assigned.length > 0) {
      console.log(`[sync] Auto-assigned IDs to ${assigned.length} rows`);
    }

    const changes = await diffAgainstCurrent();

    if (changes.length === 0) {
      await sendMessage("No changes detected in the sheet.");
      await takeSnapshot();
      return;
    }

    // Log each change
    for (const change of changes) {
      const eventType = change.type === "added"
        ? "task_added"
        : change.type === "deleted"
          ? "task_deleted"
          : "manual_edit_detected";

      let details = "";
      if (change.type === "edited" && change.changes) {
        details = Object.entries(change.changes)
          .map(([field, { from, to }]) => `${field}: "${from}" → "${to}"`)
          .join(", ");
      }

      log({
        eventType: eventType as any,
        taskId: change.taskId,
        taskName: change.taskName,
        details: details || `Manual ${change.type}`,
        source: "manual_sheet_edit",
      });
    }

    // Build summary
    const summary = formatChangeSummary(changes);
    await sendMessage(summary);

    // Take fresh snapshot
    await takeSnapshot();
  } catch (err) {
    console.error("[sync] Failed:", err);
    await sendMessage("Had trouble checking for sheet changes. Try again in a moment.");
  }
}

/** Runs automatically before the briefing to catch manual sheet edits. Returns a summary string or null if nothing changed. */
export async function proactiveSync(): Promise<string | null> {
  try {
    await autoAssignIds();
    const changes = await diffAgainstCurrent();
    if (changes.length === 0) return null;

    for (const change of changes) {
      log({
        eventType: (change.type === "added" ? "task_added" : change.type === "deleted" ? "task_deleted" : "manual_edit_detected") as any,
        taskId: change.taskId,
        taskName: change.taskName,
        details: `Proactive sync — ${change.type}`,
        source: "manual_sheet_edit",
      });
    }

    await takeSnapshot();
    return formatChangeSummary(changes);
  } catch (err) {
    console.error("[sync] Proactive sync failed:", err);
    return null;
  }
}

/** Builds a human-readable summary of sheet changes using +/~/- prefixes. */
function formatChangeSummary(changes: TaskChange[]): string {
  const parts: string[] = ["Detected sheet changes:"];

  for (const change of changes) {
    if (change.type === "added") {
      parts.push(`+ Added: "${change.taskName}"`);
    } else if (change.type === "deleted") {
      parts.push(`- Removed: "${change.taskName}"`);
    } else if (change.type === "edited" && change.changes) {
      const fields = Object.entries(change.changes)
        .map(([field, { to }]) => `${field}→${to}`)
        .join(", ");
      parts.push(`~ Edited "${change.taskName}": ${fields}`);
    }
  }

  return parts.join("\n");
}
