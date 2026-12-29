import { chat } from "../claude/client";
import { readMemory, appendToSection, updateSection } from "../memory";
import { sendMessage } from "../signal/client";
import { log } from "../logger";

/** Saves a behavioral instruction to the memory file. Claude decides which section to update; falls back to Feedback history if parsing fails. */
export async function handleFeedback(message: string): Promise<void> {
  try {
    const memory = await readMemory();

    const reply = await chat(
      `The user gave you this behavioral instruction: "${message}"

Current memory file:
---
${memory}
---

Determine which section to update (Preferences, Patterns, Feedback history, or Areas) and what to add or change.

Respond with ONLY a JSON object:
{
  "section": "Preferences" | "Patterns" | "Feedback history" | "Areas",
  "action": "append" | "update",
  "content": "the line to add or the full new section content",
  "confirmation": "a brief, friendly confirmation message to the user"
}

No markdown fencing.`,
      []
    );

    let parsed;
    try {
      const cleaned = reply.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();
      parsed = JSON.parse(cleaned);
    } catch {
      // If Claude doesn't return valid JSON, just acknowledge and append to Feedback history
      const datestamp = new Date().toISOString().split("T")[0];
      await appendToSection("Feedback history", `- ${datestamp}: ${message}`);
      await sendMessage("Got it — I'll keep that in mind.");
      log({
        eventType: "feedback_given",
        details: message,
        source: "user_message",
      });
      return;
    }

    // Validate section name against allowlist to prevent Claude from writing to unexpected sections
    const ALLOWED_SECTIONS = ["Preferences", "Patterns", "Feedback history", "Product feedback", "Areas"];
    if (!ALLOWED_SECTIONS.includes(parsed.section)) {
      parsed.section = "Feedback history";
    }

    if (parsed.action === "append") {
      await appendToSection(parsed.section, `- ${parsed.content}`);
    } else {
      await updateSection(parsed.section, parsed.content);
    }

    log({
      eventType: "feedback_given",
      details: `Section: ${parsed.section} | ${message}`,
      source: "user_message",
    });

    await sendMessage(parsed.confirmation || "Got it — preference saved.");
  } catch (err) {
    console.error("[feedback] Failed:", err);
    await sendMessage("I had trouble saving that. Can you try rephrasing?");
  }
}
