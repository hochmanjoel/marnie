import * as datastore from "../datastore";
import { sendMessage } from "../signal/client";
import type { Task } from "../datastore";

const MAX_TASK_NAME_LENGTH = 40;

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + "…";
}

/** Lists active tasks grouped by area. Optionally filters by area or project name (e.g. "list health"). */
export async function handleList(message: string): Promise<void> {
  const filter = message.trim()
    .replace(/^list\s*/i, "")
    .trim()
    .toLowerCase();

  const tasks = await datastore.getTasksByFilter({ status: ["Todo", "In Progress"] });

  if (tasks.length === 0) {
    await sendMessage("No active tasks.");
    return;
  }

  // Filter by area or project if specified
  let filtered = tasks;
  if (filter) {
    filtered = tasks.filter(
      (t) =>
        t.area.toLowerCase() === filter ||
        t.project.toLowerCase() === filter
    );
    if (filtered.length === 0) {
      await sendMessage(`No active tasks in "${filter}".`);
      return;
    }
  }

  // Group by area
  const byArea: Record<string, Task[]> = {};
  for (const task of filtered) {
    const area = task.area || "Uncategorized";
    if (!byArea[area]) byArea[area] = [];
    byArea[area].push(task);
  }

  const lines: string[] = [];
  for (const [area, areaTasks] of Object.entries(byArea)) {
    lines.push(`${area}:`);
    for (const t of areaTasks) {
      const name = truncate(t.task, MAX_TASK_NAME_LENGTH);
      const suffix = t.priority === "High" ? " ⚡" : t.priority === "Someday" ? " 💤" : "";
      lines.push(`  • ${name}${suffix}`);
    }
  }

  await sendMessage(lines.join("\n"));
}
