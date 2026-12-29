import { resolve, dirname } from "path";

/** Absolute path to the project root, derived from this file's location (not CWD). */
const PROJECT_ROOT = resolve(dirname(import.meta.dir), "..");

/** Absolute path to the data directory (persisted across deploys via Railway volume). */
export const DATA_DIR = resolve(PROJECT_ROOT, "data");

/** Resolve a filename within the data directory. */
export function dataPath(filename: string): string {
  return resolve(DATA_DIR, filename);
}
