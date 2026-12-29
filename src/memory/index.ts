import { dataPath } from "../utils/paths";

const MEMORY_PATH = dataPath("memory.md");
const MEMORY_BACKUP_PATH = dataPath("memory.md.bak");

// Promise-chain mutex: each call waits for the previous one to finish,
// preventing partial-write corruption when multiple handlers fire at once.
let lock: Promise<void> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = lock;
  lock = next; // future callers will wait on this promise
  return prev.then(fn).finally(() => release!());
}

/** Read the entire markdown memory file, returning "" if it doesn't exist yet. */
export async function readMemory(): Promise<string> {
  return withLock(async () => {
    const file = Bun.file(MEMORY_PATH);
    if (!(await file.exists())) return "";
    return file.text();
  });
}

/** Overwrite memory file, backing up current version first to prevent data loss. */
export async function writeMemory(content: string): Promise<void> {
  return withLock(async () => {
    // Backup current version before overwriting
    const file = Bun.file(MEMORY_PATH);
    if (await file.exists()) {
      const current = await file.text();
      await Bun.write(MEMORY_BACKUP_PATH, current);
    }
    await Bun.write(MEMORY_PATH, content);
  });
}

/** Extract text under a ## heading, up to the next ## heading or EOF. */
export async function getSection(heading: string): Promise<string> {
  const content = await readMemory();
  // Split on ## headings, find the one we want
  const sections = content.split(/^## /m);
  for (const section of sections) {
    if (section.startsWith(heading)) {
      // Remove the heading line and trim
      const body = section.slice(section.indexOf("\n") + 1);
      return body.trim();
    }
  }
  return "";
}

/** Replace a ## section's body, or append the section if it doesn't exist. */
export async function updateSection(heading: string, newContent: string): Promise<void> {
  const content = await readMemory();
  // Split on ## headings, rebuild with the updated section
  const sections = content.split(/^(?=## )/m);
  let found = false;
  const updated = sections.map((section) => {
    if (section.startsWith(`## ${heading}`)) {
      found = true;
      return `## ${heading}\n${newContent}\n\n`;
    }
    return section;
  }).join("");
  if (found) {
    await writeMemory(updated);
  } else {
    // Append new section
    await writeMemory(content.trimEnd() + `\n\n## ${heading}\n${newContent}\n`);
  }
}

/** Add a line to the end of a section (creates the section if missing). */
export async function appendToSection(heading: string, line: string): Promise<void> {
  const existing = await getSection(heading);
  const updated = existing ? `${existing}\n${line}` : line;
  await updateSection(heading, updated);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
