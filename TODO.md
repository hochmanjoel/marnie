# TODO.md

The next 3–10 things, in rough priority order. This is **not** a bug tracker or a backlog — use issues for those. This is the short list of what's actually getting worked on next.

Prune aggressively. If something has been sitting here for three weeks without movement, either do it, file it as an issue, or delete it.

---

## Now

- [ ] **Assign emojis to different priority levels** — Visual distinction in briefings/lists.
- [ ] **Reminder snooze** — Reply `snooze`/`s`/`S` + duration (`30m`, `3h`) or specific time (`tomorrow @ 3p`). Marnie does not proactively offer snooze — the user initiates.

## Next

- [ ] **Switch to `json-rpc-native` mode on Railway** — Same speed as `json-rpc` but lower memory footprint (signal-cli docs confirm). Change `MODE` env var when deploying.
- [ ] **Ongoing Claude context for dependencies** — Keep dependency docs in `context/` so Claude has accurate API references when building.

## Maybe

- [ ] **Recipe tracker** — Marnie feature. Send recipe links via Signal, extract/store structured recipe data or save raw HTML. Separate module from task management.
- [ ] **Dependency release tracking** — GitHub Dependabot or scheduled agent to check for updates weekly.
- [ ] **Re-evaluate reminders vs Siri** — After real usage, decide if Marnie reminders add value over Siri or if they should focus on task-specific nudges only.
- [ ] **Birthday reminders module** — Track family/friends birthdays (name, month/day, optional lead time per person), surface in morning briefing N days ahead and/or on the day. Separate from calendar so it doesn't clutter it. *Open Q:* storage (new sheet tab vs memory section), capture UX, per-person lead time.
- [ ] **Multi-command parsing** — Support compound messages like "c 1 and add: call vet tomorrow" or "add: laundry; add: groceries". *Open Q:* explicit separators (`;`, ` && `) vs. Claude-driven implicit splitting — explicit is simpler, implicit is nicer but brittle ("add milk and eggs" is one task, not two).
