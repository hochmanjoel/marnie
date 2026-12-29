import { describe, expect, it, beforeEach, mock, spyOn } from "bun:test";

// Mock the router and config before importing webhook
const routedMessages: string[] = [];
mock.module("../src/router", () => ({
  routeMessage: async (msg: string) => { routedMessages.push(msg); },
}));
mock.module("../src/config", () => ({
  config: {
    userPhoneNumber: "+15551234567",
    userSignalUuid: "uuid-user",
    signalApiUrl: "http://localhost:8080",
    signalBotNumber: "+15559876543",
  },
}));

// Capture outbound alerts instead of hitting the network.
const sentMessages: string[] = [];
mock.module("../src/signal/client", () => ({
  sendMessage: async (text: string) => { sentMessages.push(text); },
}));

const { handleWebhook } = await import("../src/signal/webhook");

/** A sealed-sender envelope whose decryption failed: every sender field null. */
function hollowPayload(timestamp: number) {
  return {
    jsonrpc: "2.0",
    method: "receive",
    params: {
      envelope: {
        source: null,
        sourceNumber: null,
        sourceUuid: null,
        sourceName: null,
        sourceDevice: null,
        timestamp,
        serverReceivedTimestamp: timestamp,
        serverDeliveredTimestamp: timestamp,
      },
      account: "+15559876543",
    },
  };
}

function makePayload(opts: {
  sourceNumber?: string | null;
  sourceUuid?: string;
  message?: string;
  timestamp?: number;
}) {
  return {
    jsonrpc: "2.0",
    method: "receive",
    params: {
      envelope: {
        source: opts.sourceUuid ?? "uuid-user",
        sourceNumber: opts.sourceNumber ?? null,
        sourceUuid: opts.sourceUuid ?? "uuid-user",
        sourceName: "User",
        timestamp: opts.timestamp ?? Date.now(),
        dataMessage: opts.message ? {
          timestamp: opts.timestamp ?? Date.now(),
          message: opts.message,
        } : undefined,
      },
      account: "+15559876543",
    },
  };
}

beforeEach(() => {
  routedMessages.length = 0;
});

describe("webhook", () => {
  describe("auth", () => {
    it("accepts messages whose UUID matches the configured user UUID", async () => {
      await handleWebhook(makePayload({
        sourceUuid: "uuid-user",
        message: "hello",
        timestamp: 1,
      }) as any);
      expect(routedMessages).toEqual(["hello"]);
    });

    it("accepts UUID-matched messages even when sourceNumber is null", async () => {
      // Sealed-sender messages from a sender not in the bot's contacts
      // arrive with sourceNumber=null — auth must still pass on UUID.
      await handleWebhook(makePayload({
        sourceNumber: null,
        sourceUuid: "uuid-user",
        message: "sealed",
        timestamp: 2,
      }) as any);
      expect(routedMessages).toEqual(["sealed"]);
    });

    it("does not log Signal UUIDs when dropping a message", async () => {
      const logSpy = spyOn(console, "log").mockImplementation(() => {});
      const duplicate = makePayload({ message: "hi", timestamp: 7001 }) as any;
      await handleWebhook(makePayload({ sourceUuid: "uuid-stranger", message: "hi", timestamp: 7000 }) as any);
      await handleWebhook(duplicate);
      await handleWebhook(duplicate);
      const output = logSpy.mock.calls.flat().join("\n");
      logSpy.mockRestore();
      expect(output).toContain("drop");
      expect(output).not.toContain("uuid-");
    });

    it("drops messages whose UUID does not match", async () => {
      await handleWebhook(makePayload({
        sourceNumber: "+15551234567", // matching number must not bypass UUID check
        sourceUuid: "uuid-stranger",
        message: "hello",
        timestamp: 3,
      }) as any);
      expect(routedMessages).toEqual([]);
    });

    it("ignores messages without a data message", async () => {
      await handleWebhook(makePayload({
        sourceUuid: "uuid-user",
        message: undefined,
        timestamp: 4,
      }) as any);
      expect(routedMessages).toEqual([]);
    });
  });

  describe("dedup", () => {
    it("processes the same message only once", async () => {
      const payload = makePayload({
        sourceUuid: "uuid-user",
        message: "hello",
        timestamp: 100,
      });
      await handleWebhook(payload as any);
      await handleWebhook(payload as any);
      expect(routedMessages).toEqual(["hello"]);
    });

    it("processes different timestamps as separate messages", async () => {
      await handleWebhook(makePayload({
        sourceUuid: "uuid-user",
        message: "hello",
        timestamp: 200,
      }) as any);
      await handleWebhook(makePayload({
        sourceUuid: "uuid-user",
        message: "hello",
        timestamp: 201,
      }) as any);
      expect(routedMessages).toEqual(["hello", "hello"]);
    });
  });

  describe("decryption failure detection", () => {
    it("alerts the user once when a hollow (null-sender) envelope arrives", async () => {
      // Start from a recovered state, then clear the warmup's effects.
      await handleWebhook(makePayload({ sourceUuid: "uuid-user", message: "warmup", timestamp: 9000 }) as any);
      routedMessages.length = 0;
      sentMessages.length = 0;

      await handleWebhook(hollowPayload(9001) as any);

      expect(sentMessages.length).toBe(1);
      expect(sentMessages[0]).toContain("couldn't decrypt");
      expect(routedMessages).toEqual([]); // a hollow envelope is never routed
    });

    it("does not re-alert on repeated hollow envelopes in the same incident", async () => {
      sentMessages.length = 0; // already alerted by the previous test, still armed
      await handleWebhook(hollowPayload(9002) as any);
      await handleWebhook(hollowPayload(9003) as any);
      expect(sentMessages.length).toBe(0);
    });

    it("re-arms after a clean message so the next incident alerts again", async () => {
      await handleWebhook(makePayload({ sourceUuid: "uuid-user", message: "recovered", timestamp: 9004 }) as any);
      sentMessages.length = 0;
      await handleWebhook(hollowPayload(9005) as any);
      expect(sentMessages.length).toBe(1);
    });
  });

  describe("malformed payloads", () => {
    it("ignores payloads without params", async () => {
      await handleWebhook({} as any);
      expect(routedMessages).toEqual([]);
    });

    it("ignores payloads without envelope", async () => {
      await handleWebhook({ params: {} } as any);
      expect(routedMessages).toEqual([]);
    });
  });
});
