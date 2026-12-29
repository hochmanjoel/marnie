import { describe, expect, it } from "bun:test";
import { SheetsDatastore } from "../src/datastore/sheets";
import type { Task } from "../src/datastore";

const FORMULA = '=IMPORTDATA("https://example.com")';

const task: Task = {
  id: "abc", area: "", project: "", task: FORMULA, priority: "Normal", dueDate: "",
  status: "Todo", lastSuggested: "", dateAdded: "", dateCompleted: "", notes: "",
};

/** Datastore backed by a fake document that records the options of every write. */
function fakeStore(rowId: string) {
  const writes: unknown[] = [];
  const values: Record<string, string> = { ID: rowId, Task: "Existing" };
  const row = {
    get: (key: string) => values[key],
    set: (key: string, value: string) => { values[key] = value; },
    save: async (options: unknown) => { writes.push(options); },
  };
  const sheet = {
    addRow: async (_row: unknown, options: unknown) => { writes.push(options); },
    getRows: async () => [row],
  };
  const store = new SheetsDatastore();
  Object.assign(store, {
    initialized: true,
    doc: { sheetsByTitle: { "Task List": sheet, "Activity Log": sheet } },
  });
  return { store, writes };
}

describe("sheet writes store literal text, never formulas", () => {
  it("covers adding, updating, and logging", async () => {
    const { store, writes } = fakeStore("abc");
    await store.addTask(task);
    await store.addTaskWithId(task);
    await store.updateTask("abc", { task: FORMULA });
    await store.appendActivityLog({
      timestamp: "", eventType: "task_added", taskId: "abc", taskName: FORMULA, details: "", source: "system",
    });
    expect(writes).toEqual(Array(4).fill({ raw: true }));
  });

  it("covers assigning IDs to manually added rows", async () => {
    const { store, writes } = fakeStore("");
    await store.autoAssignIds();
    expect(writes).toEqual([{ raw: true }]);
  });
});
