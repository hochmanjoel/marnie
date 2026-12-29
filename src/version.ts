import pkg from "../package.json" with { type: "json" };

/** Calver release tag (YYYY.MM.DD). Bump in package.json on each deploy. */
export const VERSION: string = (pkg as { version?: string }).version ?? "unknown";
