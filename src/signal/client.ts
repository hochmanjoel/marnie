/** Outbound Signal messaging via signal-cli REST API. */
import { config } from "../config";

// Signal has no hard limit, but long messages render poorly on mobile
const MAX_MESSAGE_LENGTH = 2000;

/** Send a single message (must be within MAX_MESSAGE_LENGTH). */
async function sendSingle(text: string, recipient: string): Promise<void> {
  const response = await fetch(`${config.signalApiUrl}/v2/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: text,
      number: config.signalBotNumber,
      recipients: [recipient],
    }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Signal send failed (${response.status}): ${body}`);
  }
}

/** Send a message to the user (default) or another recipient, auto-splitting if too long. */
export async function sendMessage(text: string, recipient?: string): Promise<void> {
  const to = recipient ?? config.userPhoneNumber;

  if (text.length <= MAX_MESSAGE_LENGTH) {
    return sendSingle(text, to);
  }

  // Split on newline boundaries to avoid breaking mid-sentence
  const chunks: string[] = [];
  let current = "";

  for (const line of text.split("\n")) {
    if (current.length + line.length + 1 > MAX_MESSAGE_LENGTH) {
      if (current) chunks.push(current);
      current = line;
    } else {
      current = current ? current + "\n" + line : line;
    }
  }
  if (current) chunks.push(current);

  for (const chunk of chunks) {
    await sendSingle(chunk, to);
  }
}

/** Health check for the signal-cli REST API (5s timeout). */
export async function pingSignalApi(): Promise<boolean> {
  try {
    const response = await fetch(`${config.signalApiUrl}/v1/health`, {
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
