# RESEARCH.md

Exploration log. Things tried, whether they worked, and what we learned. This is the "don't make me read the same stale Stack Overflow answer twice" file.

**When to add an entry:** when you (or the agent) spent real time evaluating something — a library, an approach, a debugging hypothesis — and the answer is worth remembering. Especially important for dead ends: "we tried X, it doesn't work because Y" saves the next person an hour.

**When not to add an entry:** successes that are now visible in the committed code don't need a log entry. The code speaks for itself.

**Format:** dated, short, honest. Include links to external sources you relied on.

---

## Entry template — copy this

```
## YYYY-MM-DD — Short title of the question or hypothesis

**Question:** What were we trying to figure out?

**What I tried:**
- Approach 1: result
- Approach 2: result

**Conclusion:** What we now believe. If unresolved, say so.

**Sources:** links, if any.

**Related:** links to `DECISIONS.md` entries, issues, or PRs this informed.
```

---

## 2026-04-19 — Per-task skip count as a "this isn't getting done" signal

**Question:** Can we infer that a task is being avoided (vs just "not relevant today") from how many times it's been surfaced in a briefing without being completed?

**What I tried:**
- Tracked an integer `Skip Count` column on each task. Incremented every time the task appeared in a briefing without a completion before the next briefing.
- Surfaced "skipped N times" in briefings to flag the staleness.
- Considered using high skip count to demote a task in priority, or to ask Claude to phrase it differently.

**Conclusion:** Doesn't work. The signal is too blunt — a high skip count meant "actively avoided" or "low priority right now" or "I forgot it was on the list" with equal probability. Demoting based on it punished real-but-not-urgent tasks. Surfacing the count to the user felt nagging without being useful. Removed in the 2026-04-19 scope-down.

If revisited: don't infer — ask. Senior UX Researcher's recommendation #6 in `context/expert-review-findings.md` is the better shape: after N skips, ask "Still want this?" rather than label it. That makes the user the source of truth instead of trying to read it from behavior.

**Sources:** [context/expert-review-findings.md](context/expert-review-findings.md) (UX Researcher §6).

**Related:** `DECISIONS.md` "Scope-down: cut six features" (2026-04-19). The `Skip Count` column may still exist in the live sheet — safe to delete manually; no code reads or writes it.

---

<!-- New entries go here, newest first -->
