import { sendMessage } from "../signal/client";
import { VERSION } from "../version";

export async function handleVersion(_message: string): Promise<void> {
  await sendMessage(`Marnie v${VERSION}`);
}
