import { sendMessage } from "../signal/client";

const HELP_TEXT = `Marnie cheat sheet:

Add: \`add: laundry\` or \`a laundry tomorrow\`
Complete: \`c laundry\`, or \`1\` / \`1, 3\` from briefing
List: \`list\`, \`list health\`
Edit: \`e laundry due friday\`
Delete: \`d laundry\`
Remind: \`remind me to call at 3pm\`
Sync sheet edits: \`sync\`
Undo last action: \`undo\` (or "wait")
Product feedback: \`pf <note>\`, \`pf list\`
Version: \`version\`
Help: \`help\` or \`?\``;

export async function handleHelp(_message: string): Promise<void> {
  await sendMessage(HELP_TEXT);
}
