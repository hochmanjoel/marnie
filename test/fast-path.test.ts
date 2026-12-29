import { describe, expect, it, beforeEach } from "bun:test";
import { fastPathMatch } from "../src/router/fast-path";
import { session } from "../src/conversation/state";

describe("fast-path matching", () => {
  describe("capture", () => {
    it("matches 'add:' prefix", () => {
      expect(fastPathMatch("add: call plumber")).toBe("capture");
    });

    it("matches 'Add:' case insensitive", () => {
      expect(fastPathMatch("Add: buy milk")).toBe("capture");
    });

    it("matches 'add ' prefix", () => {
      expect(fastPathMatch("add buy milk")).toBe("capture");
    });
  });

  describe("complete (numbered)", () => {
    beforeEach(() => {
      // Simulate a recent briefing
      session.setBriefingTasks(["task-1", "task-2", "task-3"]);
    });

    it("matches single number", () => {
      expect(fastPathMatch("1")).toBe("complete");
    });

    it("matches multiple numbers with spaces", () => {
      expect(fastPathMatch("2 3")).toBe("complete");
    });

    it("matches numbers with 'and'", () => {
      expect(fastPathMatch("1 and 3")).toBe("complete");
    });

    it("matches comma-separated numbers", () => {
      expect(fastPathMatch("1, 2, 3")).toBe("complete");
    });

    it("does NOT match numbers without recent briefing", () => {
      session.setBriefingTasks([]); // clear briefing
      expect(fastPathMatch("1")).toBeNull();
    });
  });

  describe("undo", () => {
    it("matches 'undo'", () => {
      expect(fastPathMatch("undo")).toBe("undo");
    });

    it("matches 'wait'", () => {
      expect(fastPathMatch("wait")).toBe("undo");
    });

    it("matches 'not that'", () => {
      expect(fastPathMatch("not that")).toBe("undo");
    });

    it("matches 'that was wrong'", () => {
      expect(fastPathMatch("That Was Wrong")).toBe("undo");
    });
  });

  describe("sync", () => {
    it("matches 'done editing'", () => {
      expect(fastPathMatch("done editing")).toBe("sync");
    });

    it("matches 'just updated the sheet'", () => {
      expect(fastPathMatch("just updated the sheet")).toBe("sync");
    });
  });

  describe("delete", () => {
    it("matches 'd ' shorthand", () => {
      expect(fastPathMatch("d call plumber")).toBe("delete");
    });

    it("matches 'D ' case insensitive", () => {
      expect(fastPathMatch("D buy milk")).toBe("delete");
    });

    it("matches 'delete ' prefix", () => {
      expect(fastPathMatch("delete the groceries task")).toBe("delete");
    });

    it("does NOT match bare 'd' without space+text", () => {
      expect(fastPathMatch("d")).toBeNull();
    });
  });

  describe("edit", () => {
    it("matches 'e ' shorthand", () => {
      expect(fastPathMatch("e plumber high priority")).toBe("edit");
    });

    it("matches 'edit ' prefix", () => {
      expect(fastPathMatch("edit plumber area house")).toBe("edit");
    });

    it("does NOT match bare 'e' without space+text", () => {
      expect(fastPathMatch("e")).toBeNull();
    });
  });

  describe("list", () => {
    it("matches bare 'list'", () => {
      expect(fastPathMatch("list")).toBe("list");
    });

    it("matches 'list' with area filter", () => {
      expect(fastPathMatch("list health")).toBe("list");
    });

    it("matches 'list' case insensitive", () => {
      expect(fastPathMatch("List Hobbies")).toBe("list");
    });
  });

  describe("no match (falls through to Claude)", () => {
    it("returns null for conversational messages", () => {
      expect(fastPathMatch("how's my week looking?")).toBeNull();
    });

    it("returns null for ambiguous task-like messages", () => {
      expect(fastPathMatch("I need to clean out the shed")).toBeNull();
    });

    it("returns null for triage requests", () => {
      expect(fastPathMatch("what should I work on?")).toBeNull();
    });
  });
});
