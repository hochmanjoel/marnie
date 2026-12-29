import { describe, expect, it, beforeEach } from "bun:test";
import { resolve } from "path";
import { readMemory, writeMemory, getSection, updateSection, appendToSection } from "../src/memory";

// Tests use the real data/memory.md file — save and restore around each test
let originalContent: string;

beforeEach(async () => {
  originalContent = await readMemory();
});

// Restore after each test
afterEach(async () => {
  await writeMemory(originalContent);
});

import { afterEach } from "bun:test";

describe("memory", () => {
  describe("readMemory / writeMemory", () => {
    it("round-trips content", async () => {
      await writeMemory("## Test\nhello world\n");
      const result = await readMemory();
      expect(result).toBe("## Test\nhello world\n");
    });
  });

  describe("getSection", () => {
    it("extracts a section by heading", async () => {
      await writeMemory("## Preferences\n- pref1\n- pref2\n\n## Patterns\n- pat1\n");
      const result = await getSection("Preferences");
      expect(result).toBe("- pref1\n- pref2");
    });

    it("returns empty string for missing section", async () => {
      await writeMemory("## Preferences\n- pref1\n");
      const result = await getSection("Nonexistent");
      expect(result).toBe("");
    });

    it("handles section at end of file", async () => {
      await writeMemory("## Preferences\n- pref1\n\n## Areas\n- Health\n- Hobbies\n");
      const result = await getSection("Areas");
      expect(result).toBe("- Health\n- Hobbies");
    });
  });

  describe("updateSection", () => {
    it("replaces an existing section", async () => {
      await writeMemory("## Preferences\n- old\n\n## Patterns\n- pat\n");
      await updateSection("Preferences", "- new pref");
      const result = await getSection("Preferences");
      expect(result).toBe("- new pref");
    });

    it("preserves other sections", async () => {
      await writeMemory("## Preferences\n- old\n\n## Patterns\n- pat\n");
      await updateSection("Preferences", "- new pref");
      const patterns = await getSection("Patterns");
      expect(patterns).toBe("- pat");
    });

    it("appends a new section if heading does not exist", async () => {
      await writeMemory("## Preferences\n- pref\n");
      await updateSection("NewSection", "- new content");
      const result = await getSection("NewSection");
      expect(result).toBe("- new content");
    });
  });

  describe("appendToSection", () => {
    it("adds a line to an existing section", async () => {
      await writeMemory("## Preferences\n- pref1\n\n## Patterns\n");
      await appendToSection("Preferences", "- pref2");
      const result = await getSection("Preferences");
      expect(result).toContain("- pref1");
      expect(result).toContain("- pref2");
    });

    it("creates the section if missing", async () => {
      await writeMemory("## Preferences\n- pref1\n");
      await appendToSection("Feedback history", "- 2026-04-03: test");
      const result = await getSection("Feedback history");
      expect(result).toBe("- 2026-04-03: test");
    });
  });
});
