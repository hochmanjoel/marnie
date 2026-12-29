import { describe, expect, it } from "bun:test";
import { parseTaskChanges } from "../src/datastore/validate";

describe("parseTaskChanges", () => {
  it("accepts allowed fields and values", () => {
    const changes = { priority: "High", status: "Done", dueDate: "2026-04-15", notes: "", task: "Buy milk" };
    expect(parseTaskChanges(changes)).toEqual(changes as any);
  });

  it("allows clearing a due date", () => {
    expect(parseTaskChanges({ dueDate: "" })).toEqual({ dueDate: "" });
  });

  it("rejects fields Claude must not change", () => {
    expect(parseTaskChanges({ id: "other", notes: "x" })).toBeNull();
  });

  it("rejects invalid values", () => {
    expect(parseTaskChanges({ status: "garbage" })).toBeNull();
    expect(parseTaskChanges({ priority: "Urgent" })).toBeNull();
    expect(parseTaskChanges({ dueDate: "whenever" })).toBeNull();
    expect(parseTaskChanges({ task: " " })).toBeNull();
    expect(parseTaskChanges({ notes: 5 })).toBeNull();
  });

  it("rejects missing or empty changes", () => {
    expect(parseTaskChanges(undefined)).toBeNull();
    expect(parseTaskChanges({})).toBeNull();
  });
});
