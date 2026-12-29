import { describe, expect, it, beforeEach, spyOn } from "bun:test";
import { session } from "../src/conversation/state";
import { routeMessage, setHandler } from "../src/router";

describe("conversation state", () => {
  beforeEach(() => {
    // Reset session state
    session.messages = [];
    session.briefingTaskIds = [];
    session.pendingClarification = null;
  });

  describe("message buffer", () => {
    it("stores messages", () => {
      session.addMessage("user", "hello");
      session.addMessage("assistant", "hi");
      const msgs = session.getRecentMessages();
      expect(msgs).toHaveLength(2);
      expect(msgs[0]!.text).toBe("hello");
      expect(msgs[1]!.text).toBe("hi");
    });

    it("limits to MAX_MESSAGES", () => {
      for (let i = 0; i < 25; i++) {
        session.addMessage("user", `msg ${i}`);
      }
      const msgs = session.getRecentMessages();
      expect(msgs).toHaveLength(20);
      expect(msgs[0]!.text).toBe("msg 5"); // oldest retained
    });
  });

  describe("briefing task IDs", () => {
    it("returns null when no briefing tasks set", () => {
      expect(session.getBriefingTaskIds()).toBeNull();
    });

    it("returns IDs after setting", () => {
      session.setBriefingTasks(["a", "b", "c"]);
      expect(session.getBriefingTaskIds()).toEqual(["a", "b", "c"]);
    });

    it("persists until replaced by new briefing", () => {
      session.setBriefingTasks(["a", "b"]);
      // Simulate time passing — IDs should NOT expire
      expect(session.getBriefingTaskIds()).toEqual(["a", "b"]);
    });

    it("replaces old IDs with new briefing", () => {
      session.setBriefingTasks(["a", "b"]);
      session.setBriefingTasks(["x", "y", "z"]);
      expect(session.getBriefingTaskIds()).toEqual(["x", "y", "z"]);
    });
  });

  describe("pending clarification", () => {
    it("stores and retrieves pending state", () => {
      session.pendingClarification = {
        type: "delete_confirm",
        data: { task: { id: "123", task: "test" } },
      };
      expect(session.pendingClarification!.type).toBe("delete_confirm");
    });

    it("is cleared on session prune", () => {
      // Add a message with an old timestamp to trigger pruning
      session.messages = [{
        role: "user",
        text: "old",
        timestamp: Date.now() - 31 * 60 * 1000, // 31 minutes ago
      }];
      session.pendingClarification = {
        type: "delete_confirm",
        data: {},
      };
      // Adding a new message triggers pruneIfStale
      session.addMessage("user", "new");
      expect(session.pendingClarification).toBeNull();
    });
  });
});

describe("routing logs", () => {
  it("does not log message text", async () => {
    session.pendingClarification = null;
    setHandler("capture", async () => {});
    const logSpy = spyOn(console, "log").mockImplementation(() => {});

    await routeMessage("add: private errand");
    session.pendingClarification = { type: "capture_duplicate", data: {} };
    await routeMessage("private reply");
    session.pendingClarification = null;

    const output = logSpy.mock.calls.flat().join("\n");
    logSpy.mockRestore();
    expect(output).toContain("capture");
    expect(output).not.toContain("private");
  });
});
