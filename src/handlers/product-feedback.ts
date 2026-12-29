/** Logs product feedback (feature requests, bugs, UX suggestions) to a separate memory section.
 *  Distinguished from preferences — preferences change runtime behavior, product feedback is reviewed during dev. */
import { appendToSection, getSection } from "../memory";
import { sendMessage } from "../signal/client";
import { log } from "../logger";

export async function handleProductFeedback(message: string): Promise<void> {
  // Strip "pf " prefix
  const body = message.trim().replace(/^pf\s+/i, "").trim();

  if (!body) {
    await sendMessage("What's the feedback? e.g. pf list should show due dates");
    return;
  }

  // "pf list" → read back the logged feedback section
  if (/^list$/i.test(body)) {
    const section = await getSection("Product feedback");
    if (!section) {
      await sendMessage("No product feedback logged yet.");
      return;
    }
    await sendMessage(`Product feedback:\n${section}`);
    return;
  }

  const datestamp = new Date().toISOString().split("T")[0];
  await appendToSection("Product feedback", `- ${datestamp}: ${body}`);

  log({
    eventType: "feedback_given",
    details: `Product feedback: ${body}`,
    source: "user_message",
  });

  await sendMessage(`Logged: "${body}"`);
}
