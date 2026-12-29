# DECISIONS.md

Append-only log of architectural and non-trivial design decisions. Newest entries at the top.

**When to add an entry:** when a choice was made that a future reader (or agent) might otherwise re-litigate. Include the rejected options and *why* they were rejected. "Why not" is usually more valuable than "why".

**When not to add an entry:** tiny stylistic choices, decisions dictated entirely by the framework, anything the code itself makes obvious.

**Format:** use the template below. Keep entries short — the decision and the reasoning. Detailed exploration belongs in `RESEARCH.md`; point to it if relevant.

---

## Entry template — copy this

```
## YYYY-MM-DD — Short title of the decision

**Context:** 1–3 sentences on what problem we were solving.

**Decision:** What we're doing.

**Considered and rejected:**
- **Option A:** why not
- **Option B:** why not

**Consequences:** What this makes easier or harder going forward. Any follow-ups this implies.

**Revisit if:** conditions under which this should be reconsidered (e.g., "if we ever need multi-tenancy", "if request volume exceeds 10k/s").
```

---

## 2026-06-06 — Tighten morning briefing from 3-10 to hard-floor + 2-3 quick wins

**Context:** The 3-10-item morning briefing read as homework and diluted focus on what the user actually completes. Wanted to narrow to ~3 items most likely to finish, without silently dropping deadlines or important work. This reverses the April 2026 rejection of the senior UX researcher's "3-5 / hard cap 7" recommendation (see [the scope-down entry](#2026-04-19--scope-down-cut-six-features-to-simplify-the-mental-model)).

**Decision:** Two-tier selection encoded in the briefing prompt:
- **Tier 1 (must-surface, uncapped):** every overdue + due-today + due-tomorrow + HIGH-priority task. These cannot be dropped no matter how many.
- **Tier 2 (only if Tier 1 < 3):** Claude picks up to a total of 3, biased toward short/concrete quick wins. Tasks shown in the last 3 days are deprioritized (recency demotion, *not* a skip counter). No padding with Someday. In Progress treated identical to Todo.

Selection logic stays in the prompt — no scoring engine, no skip-count tracking. The Google Sheet itself is the "everything else" view; no Signal digest of the backlog.

**Considered and rejected:**
- **Weekly Sunday sweep of the full backlog:** Signal is a poor viewer for 20+ item lists; the user can open the Sheet whenever.
- **Capacity-aware briefing (`busy`/`open` commands or calendar inference):** behavioral and integration scope for a problem the user preferred to handle manually.
- **Two-tier in-message "Must-do + Stretch":** longer message; defeats the tightening goal.
- **Skip-count tracking:** previously rejected in April 2026 — too blunt a signal, felt nagging. Recency demotion is intentionally "don't repeat yourself," not "infer intent."
- **In Progress boost / Area diversity / `[morning]` `[low-energy]` tags:** unnecessary signal-shaping at this stage.

**Consequences:** High-tagging hygiene is now the load-bearing lever for surfacing big multi-step project work — quick-win bias will bury anything not marked High. `lastSuggested` is now included in the prompt as "last shown Nd ago" so Claude can apply the recency rule. The cap can balloon if many tasks are tagged High; accepted by design. Only [src/prompts/briefing.ts](src/prompts/briefing.ts) changed — scheduler, handler, and Sunday grooming reminder untouched.

**Revisit if:** The user is missing big project progress (suggests retagging more as High, or adding a `[quick]` tag convention for explicit size hints), or the briefing routinely exceeds ~5 items because High-tagging drifts.

---

## 2026-06-06 — Ideas don't belong in Marnie; capture them in the notes app

**Context:** The user sometimes has thoughts that aren't quite tasks and they were polluting the curated `Task List` or getting lost. Proposed adding a third sheet tab (`Ideas`) with an `i` / `idea` fast-path command, cross-pool fuzzy delete, and manual-edit detection via `sync`. Designed, fully implemented locally (15 files, 548+ lines, tests green), then reverted before commit.

**Decision:** Ideas live in the user's notes app, not in Marnie. Marnie stays a task-list bot.

**Considered and rejected:**
- **A separate `Ideas` sheet tab in the same spreadsheet:** built and verified end-to-end, but the conceptual cost — a second domain object, a second snapshot file, a delete handler that scores across two pools, a `(idea)` tag in disambiguation — wasn't worth the lift over just opening the notes app. Mental model violated the "Marnie is for tasks" frame.
- **A `notes` area on the Task List:** would have surfaced ideas in the morning briefing, which is exactly what the user wanted to avoid.
- **Memory.md `Product feedback` section:** that's already taken for product-of-Marnie feedback (see [the 2026-04-08 entry below](#2026-04-08--product-feedback-gets-its-own-handler-and-memory-section)) and is read at briefing time — wrong venue for general life ideas.

**Consequences:** Don't re-propose an Ideas tab unless something changes about the user's notes-app workflow. Marnie's scope stays: task add/complete/list/edit/delete/sync, plus the briefing loop.

**Revisit if:** The user's notes-app habit breaks down and ideas are getting lost again, or if a future feature (e.g. a weekly review) creates a natural reason to surface non-task thoughts inside Marnie.

---

## 2026-04-19 — Scope-down: cut six features to simplify the mental model

**Context:** Marnie had accreted: reminder handler, triage chat, skip-count tracking, pattern detection, recurring-task regen, and catch-up briefing on restart. Several were unused or noisy; the surface area was getting hard to hold in head.

**Decision:** Removed all six features.

**Considered and rejected:**
- **Keep with refinements:** every feature had a known problem (skip-count was too blunt a signal, pattern detection never changed behavior, etc.) — fixing each individually was more work than removing and re-adding later if needed.
- **Selective cut:** picking some to keep would have left the mental model still messy. Cleaner to cut all six and re-add deliberately.

**Consequences:** README §Scope notes is the canonical record of what got cut and why. New feature ideas go to `TODO.md` (formerly `context/backlog.md`); don't expand the core without updating it first. Skip-count specifically left a `Skip Count` column in the sheet that's no longer written — safe to delete manually.

**Revisit if:** the scope-down was wrong about a specific feature's value. Skip-count in particular has open design space — see `RESEARCH.md` for what failed and what to try differently.

---

## 2026-04-08 — Product feedback gets its own handler and memory section

**Context:** The user wanted to log "this UX is annoying" or "feature idea" without it polluting the operational `Preferences` / `Feedback history` sections that Claude reads on every briefing. Noise in those sections changes briefing behavior.

**Decision:** New `pf <note>` shorthand routes to a dedicated handler that writes to a `Product feedback` section in `memory.md`. Read with `pf list`. Reviewed during dev sessions, not consumed at runtime.

**Considered and rejected:**
- **Reuse the feedback handler:** mixed runtime preferences and product backlog into the same section — Claude would read product gripes during briefings.
- **Separate file outside `memory.md`:** would have needed its own reader/writer; reusing `memory.md`'s section infrastructure was simpler.

**Consequences:** Four sections now in `memory.md`: `Preferences`, `Feedback history`, `Areas`, `Product feedback`. Memory size cap (~2KB) still applies — prune `Product feedback` periodically.

**Revisit if:** product feedback volume grows enough to warrant a separate file or external tracker.

---

## 2026-04-08 — Deploy on Railway with an explicit Dockerfile

**Context:** Needed a small-scale always-on host for the bot + scheduler + signal-cli companion. Single process, single user, low traffic, ~$10–15/mo budget.

**Decision:** Railway via `Dockerfile` (oven/bun:1-alpine) and `railway.toml`. Volume mounted at `/app/data` for `memory.md` / `snapshot.json` / log buffers.

**Considered and rejected:**
- **Railpack auto-detect:** Railway's auto-builder doesn't recognize Bun projects — explicit Dockerfile was necessary regardless.
- **Fly.io / Render / a VPS:** Railway's volume + secrets + zero-config deploy was lowest friction for a one-person project. Not a strongly-held preference.

**Consequences:** `data/` directory is the only durable state outside Sheets. Anything written outside it is lost on deploy. Health check at `/v1/health` with 60s timeout; SIGTERM has 10s graceful drain to flush log buffers.

**Revisit if:** Railway pricing changes materially, or signal-cli's memory footprint exceeds the plan limit (it's Java; not cheap).

---

## 2026-04-01 — Two-tier router: fast-path regex + Claude classification

**Context:** Routing every inbound message through Claude classification adds 500ms–1.5s latency and ~$0.0005/message. Most messages are obvious shorthand (`c laundry`, `1`, `add: ...`).

**Decision:** Three-tier dispatch: (0) pending clarifications route back to the asking handler; (1) fast-path regex matches shorthand patterns and returns an intent immediately; (2) Claude classifies whatever falls through.

**Considered and rejected:**
- **Claude-only routing:** simpler code, but ~60–70% of messages would pay 500ms + Claude cost for muscle-memory shorthand.
- **Pure regex routing:** cheap and fast but can't handle natural-language phrasing ("I just finished the laundry").

**Consequences:** Adding a new intent means updating both the fast-path regex (optional) and the classify prompt (required) — see README §Extending. The two paths can drift: a fast-path match that returns a different intent than Claude would have is silently a routing bug. Test fast-path patterns against realistic inputs.

**Revisit if:** Claude-side latency or cost drops to the point where the fast-path complexity isn't justified, or the fast-path regexes become a maintenance burden.

**Origin:** Senior Architect recommendation #2 in [context/expert-review-findings.md](context/expert-review-findings.md).

---

## 2026-04-01 — Per-tab mutex + sequential activity-log buffer for Sheets writes

**Context:** Google Sheets has no transactions, no row-level locking, no atomic read-modify-write. Concurrent updates and concurrent `appendRow()` calls can drop writes.

**Decision:** Two async mutexes in `src/datastore/sheets.ts` (one per tab) serialize all API calls. Activity-log writes are buffered and flushed every few seconds via `src/logger/`.

**Considered and rejected:**
- **Skip locking, accept rare drops:** unacceptable for the activity log (it's the audit trail); marginal for the task list (race on rapid completions).
- **Postgres / SQLite:** see the separate "Sheets as datastore" decision.

**Consequences:** Throughput is bounded by single-threaded Sheets API; this is fine at one-user scale. Bypassing the mutex (e.g., a new module that calls the SDK directly) is a race waiting to happen — go through the datastore module.

**Revisit if:** workload becomes multi-user, or write volume exceeds what serial Sheets calls can keep up with.

**Origin:** Senior Backend Engineer concern #2 in [context/expert-review-findings.md](context/expert-review-findings.md).

---

## 2026-04-01 — Proactive sheet sync before briefings

**Context:** The user edits the sheet manually (rearranging, marking done, adding rows). The bot needs to see those edits but continuous polling wastes Sheets API quota.

**Decision:** Run a `proactiveSync()` (snapshot diff) immediately before each morning briefing. `sync` / "done editing" remains as a user-triggered immediate sync. No background polling.

**Considered and rejected:**
- **Continuous polling (every 30s/1m):** burns Sheets API quota; redundant since briefings only happen at scheduled times.
- **No sync, rely on user trigger only:** worked, but easy to forget "done editing" → briefings missed overnight edits.

**Consequences:** Sheet edits made just before 9am show up in that morning's briefing. Edits made *during* the day require a `sync` command to reflect immediately.

**Revisit if:** more handlers need fresh sheet state than just the briefing — at that point it's worth a longer-lived "fresh" cache, not continuous polling.

**Origin:** Senior UX Researcher recommendation #1 in [context/expert-review-findings.md](context/expert-review-findings.md).

---

## 2026-04-01 — In-memory cache on Sheets reads, 30s TTL

**Context:** Every Sheets API call is 200–800ms. A single briefing needs ~3 reads + 2 writes; without caching, that's 1–4s of wall time on the user-facing path.

**Decision:** 30s in-memory cache in `src/datastore/sheets.ts` for `getAllTasks` and `getRecentActivity`. Invalidated on every write.

**Considered and rejected:**
- **No cache:** noticeable latency on every interaction; needless API quota burn.
- **Longer TTL (5+ min):** would have surfaced stale data after manual sheet edits. 30s is short enough that race windows are tight.
- **Persistent cache (disk/Redis):** overkill for single-process; complicates invalidation.

**Consequences:** Cache hits return instantly. After a write, the next read pays the API cost (cold cache). Manual sheet edits are visible after 30s without a `sync` — `sync` is still the deterministic path.

**Revisit if:** cache invalidation becomes a footgun (e.g., a write path forgets to invalidate), or if read patterns shift enough that 30s is too long or too short.

**Origin:** Senior Architect recommendation #5 in [context/expert-review-findings.md](context/expert-review-findings.md).

---

## 2026-04-01 — Markdown `memory.md` instead of structured config

**Context:** User preferences ("don't suggest chores in the evening") are conversational, evolve over time, and need to be readable by both Claude and the user.

**Decision:** Single `data/memory.md` file with `##` sections (`Preferences`, `Feedback history`, `Areas`, `Product feedback`). Claude reads the whole file each briefing. Hand-editable with any text editor. `.bak` backup written before each mutation.

**Considered and rejected:**
- **JSON / YAML config:** schema would have to evolve every time a new preference shape emerged. Claude reads structured data fine but free prose lets the model interpret intent.
- **Database table:** overkill for a single small file; loses the "open and edit it" property.

**Consequences:** Memory size cap (~2KB) matters — file is loaded into every Claude call. Prune aggressively during Sunday grooming. Concurrency: single-writer via promise-chain mutex in `src/memory/`.

**Revisit if:** preferences become structured enough that free prose is hurting precision, or if the file outgrows the size cap regularly.

**Origin:** Senior Architect recommendation #8 in [context/expert-review-findings.md](context/expert-review-findings.md).

---

## 2026-04-01 — In-memory conversation and session state (no persistence)

**Context:** Need to track recent messages, briefing-task IDs, and pending clarifications across messages within a session.

**Decision:** All session state lives in `src/conversation/state.ts` as in-process variables. Lost on restart.

**Considered and rejected:**
- **Redis / external store:** added a runtime dependency for state that's tolerable to lose on restart. Single-user, single-process — no horizontal-scaling pressure.
- **Persist to `data/`:** small benefit (briefing IDs survive restart) for added complexity around serialization and atomicity.

**Consequences:** Restart loses pending clarifications (next message after a "Which one?" won't route back) and the recent-message buffer (briefing numbered references stop resolving). Restarts are rare enough in practice that this is acceptable.

**Revisit if:** restart frequency increases, or a feature needs cross-restart conversation continuity.

---

## 2026-04-01 — Google Sheets as datastore (not Postgres)

**Context:** Need persistent task storage with read/write access. The user wants to be able to open the data and edit rows directly without an admin UI.

**Decision:** Google Sheets as source of truth. Two tabs: `Task List` and `Activity Log`. Wrapped behind a domain-shaped interface (`getTasksByFilter`, `addTask`, etc.) in `src/datastore/`.

**Considered and rejected:**
- **Postgres / SQLite:** would have required building an admin UI for the "open and edit" use case, which is one of the user's main reasons for using the bot at all.
- **Plain JSON file:** loses concurrent-edit visibility; no row-level structure; hard to inspect.

**Consequences:** Inherits Sheets' constraints (no transactions, 300 req/min limit, 200–800ms per call). Mitigated with per-tab mutex + 30s cache (separate decisions). The domain-shaped interface means a future migration off Sheets is mechanical, not a rewrite.

**Revisit if:** rate limits become a real bottleneck, multi-user support is needed, or transactional guarantees become load-bearing.

**Origin:** Discussed in [context/marnie-prd-v1.3.md](context/marnie-prd-v1.3.md); concurrency mitigations in [context/expert-review-findings.md](context/expert-review-findings.md).

---

## 2026-04-01 — Signal as the messaging channel (not SMS or iMessage)

**Context:** Need a chat-style channel that the user uses daily, works across their devices, and is scriptable from a server.

**Decision:** Signal via `signal-cli` REST API. One Signal thread between the user's number and a dedicated bot number.

**Considered and rejected:**
- **SMS via Twilio:** per-message cost, carrier middleman, no E2E encryption.
- **iMessage:** no clean server-side scripting; requires a Mac in the loop.
- **Slack / Discord / Telegram:** The user doesn't live in those apps; Signal is already daily-driver.

**Consequences:** signal-cli is a Java process that must run alongside Marnie (memory-hungry — bumps Railway plan choice). signal-cli session can be lost (rare but catastrophic) — periodic health ping in `src/scheduler/` mitigates. Signal's 2000-char message cap drives message-splitting in long briefings.

**Revisit if:** signal-cli reliability becomes a recurring pain, or the user switches primary chat apps.

---

## 2026-05-12 — Webhook auth keys off configured UUID, not phone-number-on-first-contact

**Context:** After a Railway plan transition wiped the signal-cli volume, the bot's Signal account had to be re-registered. Brand-new account has no contacts cache, so Signal's sealed-sender delivery left `sourceNumber: null` on every inbound webhook from the user. The previous auth scheme — "first message from the user's phone number teaches the bot the user's UUID; subsequent number-less messages match the learned UUID" — never bootstrapped because no message ever carried a number. Marnie silently dropped every message.

**Decision:** Require a `USER_SIGNAL_UUID` env var and auth purely on `envelope.sourceUuid === config.userSignalUuid`. Removed the module-level `userUuid` cache and the `sourceNumber`-based learning branch. `USER_PHONE_NUMBER` is retained for outbound send routing only.

**Considered and rejected:**
- **Keep learn-on-first-contact, add the user as a contact on the bot account so signal-cli populates `sourceNumber`:** Worked once we did it, but the contact is in the same volume that just got wiped — the next plan-event recreates the bug. Workaround sitting on fragile state.
- **Optional UUID env var with phone-number fallback:** Per AGENTS.md "no backwards-compat shims when you can just change the code" — and the fallback path is the one that just failed in production. Keeping it would just be dead code.
- **Trust-on-first-use without any configured identity:** Re-registration of the bot effectively means any first message after restart becomes trusted, which is exploitable if the new bot number is ever known to a stranger. Configured UUID is more conservative.

**Consequences:** Future bot re-registrations no longer require a contact-add dance. The user's UUID does need to be set in Railway env before the new code starts (added 2026-05-12 alongside this change). Tests in [test/webhook.test.ts](test/webhook.test.ts) now express the new behavior including the matching-number-bypass attempt.

**Revisit if:** Marnie ever needs to support more than one user — the UUID-equality check would generalize to a set/lookup.

---

<!-- New entries go here, newest first -->
