/**
 * Inbound webhook handler for signal-cli JSON-RPC callbacks.
 * Authenticates that the sender is the configured user, deduplicates messages, then routes.
 */
import { config } from "../config";
import { routeMessage } from "../router";
import { sendMessage } from "./client";

// In-memory dedup set keyed by "uuid:timestamp" to ignore retransmissions
const processedMessages = new Set<string>();
const MAX_PROCESSED = 100;

function messageId(source: string, timestamp: number): string {
  return `${source}:${timestamp}`;
}

/** Returns true if this is a new message; false if already seen (duplicate). */
function trackMessage(id: string): boolean {
  if (processedMessages.has(id)) return false;
  processedMessages.add(id);
  // FIFO eviction — Set iteration order is insertion order
  if (processedMessages.size > MAX_PROCESSED) {
    const first = processedMessages.values().next().value!;
    processedMessages.delete(first);
  }
  return true;
}

// signal-cli JSON-RPC webhook payload
interface WebhookPayload {
  jsonrpc: string;
  method: string;
  params: {
    envelope: {
      // All sender fields come back null when sealed-sender decryption fails.
      source: string | null;
      sourceNumber: string | null;
      sourceUuid: string | null;
      sourceName: string | null;
      timestamp: number;
      dataMessage?: {
        timestamp: number;
        message: string;
      };
    };
    account: string;
  };
}

// One alert per decryption-failure incident: set when we warn the user, re-armed
// when the next message decrypts cleanly (i.e. the session has recovered).
let decryptFailureAlerted = false;

/** Validate sender identity, deduplicate, and forward the message to the router. */
export async function handleWebhook(body: WebhookPayload): Promise<void> {
  const envelope = body.params?.envelope;
  if (!envelope) {
    console.log("[webhook] drop: no envelope on payload");
    return;
  }

  // Decryption-failure detection. A sealed-sender message whose outer unwrap
  // fails arrives with every sender field null and no content sub-message —
  // signal-cli can't even recover who sent it, so it can't send the retry
  // receipt that would normally heal the session. Inbound then stays silently
  // dead until signal-api is restarted.
  // Outbound still works during this failure, so warn the user — once per incident —
  // turning a multi-day silent outage into an immediate ping.
  if (!envelope.sourceUuid && !envelope.source) {
    console.log("[webhook] decryption failure: hollow envelope (null sender) — signal-cli session likely desynced");
    if (!decryptFailureAlerted) {
      decryptFailureAlerted = true;
      await sendMessage(
        "⚠️ I just got a message I couldn't decrypt — my Signal session looks broken, so I'm " +
          "probably not seeing your messages right now. A restart of signal-api should fix it " +
          "(railway redeploy --service signal-api).",
      ).catch((err) => console.error("[webhook] failed to send decrypt-failure alert:", err));
    }
    return;
  }

  const dataMessage = envelope.dataMessage;
  if (!dataMessage?.message) {
    // Non-text envelope with a known sender (receipt, typing indicator) —
    // expected and frequent. Log keys so a future shape change is visible.
    console.log(`[webhook] drop: no dataMessage.message (envelope keys: ${Object.keys(envelope).join(",")})`);
    return;
  }

  // Signal sealed-sender delivery leaves sourceNumber=null when the recipient
  // account has no contact mapping for the sender, so auth on UUID alone.
  const senderUuid = envelope.sourceUuid || envelope.source;
  if (senderUuid !== config.userSignalUuid) {
    console.log(`[webhook] drop: sender is not the configured user`);
    return;
  }

  const id = messageId(senderUuid, dataMessage.timestamp);
  if (!trackMessage(id)) {
    console.log("[webhook] drop: duplicate message");
    return;
  }

  // A clean decrypt means any prior incident has recovered — re-arm the alert.
  decryptFailureAlerted = false;

  await routeMessage(dataMessage.message);
}
