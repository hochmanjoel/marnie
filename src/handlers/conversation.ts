import * as datastore from "../datastore";
import { readMemory } from "../memory";
import { chat } from "../claude/client";
import { sendMessage } from "../signal/client";
import { session } from "../conversation/state";
import { formatDate } from "../utils/format";

/** Fallback handler for messages that don't match a specific command. Sends the message to Claude with task context and conversation history for a natural reply. */
export async function handleConversation(message: string): Promise<void> {
  try {
    const memory = await readMemory();
    const tasks = await datastore.getTasksByFilter({ status: ["Todo", "In Progress"] });
    const taskSummary = tasks
      .slice(0, 15)
      .map((t) => {
        const parts = [`[${t.id}] ${t.task}`];
        if (t.area) parts.push(`(${t.area})`);
        if (t.dueDate) parts.push(`due ${formatDate(t.dueDate)}`);
        return parts.join(" ");
      })
      .join("\n");

    const context = `The user's active tasks:
${taskSummary || "none"}

The user's preferences/patterns:
${memory}

IMPORTANT: If the user asks you to change a task (update due date, rename, etc.), respond conversationally but also include the task ID in your response like [ID: abc123] so the system can track which task is being discussed. If the user confirms an action on a task you just mentioned, apply it to THAT task — check the conversation history carefully.`;

    const history = session.getRecentMessages();
    const reply = await chat(
      `${context}\n\nThe user says: "${message}"`,
      history
    );

    await sendMessage(reply);
  } catch (err) {
    console.error("[conversation] Failed:", err);
    await sendMessage("I'm having trouble right now. Try again in a moment.");
  }
}
