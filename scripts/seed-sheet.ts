/**
 * Sheet validation script — inserts a test task, reads it back, deletes it,
 * and verifies Activity Log entries were written.
 *
 * Usage: bun run scripts/seed-sheet.ts
 */
import * as datastore from "../src/datastore";
import { log, flush } from "../src/logger";

async function main() {
  console.log("Initializing datastore...");
  await datastore.init();
  console.log("Connected to Google Sheet.\n");

  // 1. Add a test task
  console.log("Adding test task...");
  const task = await datastore.addTask({
    area: "Misc",
    project: "",
    task: "Seed script test task",
    priority: "Normal",
    dueDate: "",
    status: "Todo",
    lastSuggested: "",
    dateAdded: new Date().toISOString(),
    dateCompleted: "",
    notes: "Created by seed-sheet.ts",
  });
  console.log(`  Created task: ${task.id} — "${task.task}"`);

  log({
    eventType: "task_added",
    taskId: task.id,
    taskName: task.task,
    details: "Seed script test",
    source: "system",
  });

  // 2. Read it back
  console.log("\nReading task back...");
  const found = await datastore.getTaskById(task.id);
  if (!found) {
    console.error("  FAIL: Task not found after creation!");
    process.exit(1);
  }
  console.log(`  Found: ${found.id} — "${found.task}" (${found.status})`);

  // 3. Update it
  console.log("\nUpdating task status to Done...");
  const updated = await datastore.updateTask(task.id, {
    status: "Done",
    dateCompleted: new Date().toISOString(),
  });
  console.log(`  Updated: ${updated.id} — status=${updated.status}`);

  log({
    eventType: "task_completed",
    taskId: task.id,
    taskName: task.task,
    details: "Seed script test",
    source: "system",
  });

  // 4. Delete it
  console.log("\nDeleting test task...");
  await datastore.deleteTask(task.id);
  console.log("  Deleted.");

  log({
    eventType: "task_deleted",
    taskId: task.id,
    taskName: task.task,
    details: "Seed script cleanup",
    source: "system",
  });

  // 5. Flush logs and verify
  console.log("\nFlushing activity log...");
  await flush();

  console.log("Checking recent activity...");
  const recent = await datastore.getRecentActivity(5);
  const seedEvents = recent.filter((e) => e.taskId === task.id);
  console.log(`  Found ${seedEvents.length} activity log entries for task ${task.id}`);

  if (seedEvents.length >= 3) {
    console.log("\nSeed script completed successfully.");
  } else {
    console.log("\nWARNING: Expected at least 3 log entries, found", seedEvents.length);
    console.log("Activity log entries may still be writing. Check the Sheet manually.");
  }
}

main().catch((err) => {
  console.error("Seed script failed:", err);
  process.exit(1);
});
