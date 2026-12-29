# Expert Review Findings

Three expert personas reviewed the PRD (marnie-prd-v1.3.md) and initial implementation plan. Their recommendations were incorporated into the final [implementation-plan.md](implementation-plan.md). This document preserves the full findings for reference.

---

## Senior Backend Engineer

### Critical Issues Identified

1. **Railway's ephemeral filesystem** — `data/queue.json`, `data/memory.md`, and `data/snapshot.json` are wiped on every deploy/restart. Must use Railway volumes from day one.

2. **Google Sheets concurrency** — No transactions, no row-level locking, no atomic read-modify-write. Rate limit: 300 req/min.
   - Race condition on rapid task completions (two concurrent updates → lost update)
   - Race condition on activity log appends (two concurrent `appendRow()` → one overwrites the other)
   - Solution: async mutex per tab, sequential activity log buffer

3. **signal-cli-rest-api reliability**
   - Webhooks not retried if server is down → must poll for missed messages on startup
   - No message ordering guarantee → consider short buffer or let Claude handle via context
   - Can lose Signal session registration (rare but catastrophic) → periodic health check
   - Duplicate webhook delivery possible → deduplicate by message timestamp+sender

4. **Error classification** — Must distinguish transient (429, 503, 529 → retry) from permanent (401, 403 → notify immediately with actionable message). Per-service backoff intervals: Sheets (1s, 2s, 4s), Claude (5s, 15s, 30s).

5. **Cron reliability** — If Railway restarts at 8:59am, 9am briefing never fires. On startup, check if today's briefing was sent; if not, fire immediately.

6. **Graceful shutdown** — Handle SIGTERM to flush pending writes before Railway kills the process.

7. **Snapshot persistence** — Sheet edit diff snapshots must survive restarts. Persist to Railway volume, not in-memory.

8. **Memory file concurrency** — Async lock needed around reads/writes. Consider having Claude regenerate the whole file on each write instead of fragile section-append parsing.

9. **Claude API token management** — Never send full task list. Pre-filter by operation type. Set token budget per interaction type. Track daily spend.

10. **Undo complexity** — Define clearly which actions are undoable (task completion, capture, edit) vs not (briefing sent, reminder fired). Maintain undo stack (last 5-10 actions). Activity log is append-only — undo appends `undo_performed`, never deletes original entry.

11. **Idempotency** — Deduplicate incoming webhooks by message timestamp+sender (set of last 100 processed IDs).

---

## Senior UX Researcher

### Recommendations (incorporated unless noted)

1. **Replace "done editing" as sole sync trigger** — Proactive sheet polling before briefings/triage. "Done editing" remains as optional immediate trigger. ✅ Incorporated

2. **Design first-week onboarding flow** — Empty sheet on day 1 = dead-end briefing. ❌ Excluded per the user's request

3. **Tighten briefing to 3-5 tasks, hard cap 7** — 10 items in Signal feels like homework. ❌ Excluded per the user's request

4. **Numbered reference expiry** — "3" at 4pm shouldn't silently complete task 3 from 9am. Add 2-3 hour decay, then confirm. ✅ Incorporated

5. **Targeted undo** — "undo the plumber one" via fuzzy match, not just stack-based. ✅ Incorporated

6. **Stale tasks as triage questions** — After N skips, ask "Still want this?" instead of labeling "skipped 7 times". ✅ Incorporated

7. **Degraded mode when Claude is down** — Fast-path handles top intents (numbers, "add:", "undo") without LLM. Others get "saved your message, will handle soon." ✅ Incorporated

8. **Spaced capability discovery** — Rotating tips in Sunday messages. ❌ Excluded per the user's request

9. **Reminder interruptions** — Prefix or buffer reminders during active conversations. ✅ Incorporated

10. **"What's on my plate?" quick status** — Compact task list, shorter than full briefing. ✅ Incorporated

11. **Vague time defaults for reminders** — "tomorrow" = 9am, "this afternoon" = 2pm, "soon" = 2 hours. Tuneable via feedback. ✅ Incorporated

12. **Disambiguation pattern visibility** — When bot applies a learned pattern, occasionally surface it so the user can catch stale assumptions. ✅ Incorporated

13. **Signal constraints** — Message length limit (~2000 chars), no editing sent messages, no threads. Plan for message splitting. ✅ Incorporated in Chunk 7

---

## Senior Architect

### Structural Recommendations

1. **Deploy first, not last** — Get echo bot on Railway in Chunk 1. Develop against real environment. ✅ Incorporated

2. **Two-tier message routing** — Fast-path pattern matching (zero latency/cost) + Claude fallback. Saves 1-3s latency and ~$5-10/mo on 60-70% of messages. ✅ Incorporated

3. **Consolidate 16 phases → 7 chunks** — Many phases were 30-minute tasks treated as milestones. ✅ Incorporated

4. **Move error handling late** — Can't design good retry logic before seeing real failures. ✅ Moved to Chunk 6

5. **Cache sheet in memory (30-60s TTL)** — Each Sheets API call = 200-800ms. A briefing needing 3 reads + 2 writes = 1-4s latency. ✅ Incorporated

6. **Domain-shaped datastore interface** — `getTasksByFilter(filter)` not `getRows(range)`. This is what makes DB migration mechanical. ✅ Incorporated

7. **Define conversation session state early** — Message buffer with sliding window + inactivity timeout. Design before router. ✅ Incorporated

8. **Memory file size cap (~2KB)** — Summarize/compress during grooming. Markdown is the right format (Claude reads it best). ✅ Incorporated

9. **Prompts in `src/prompts/`** — These are the real business logic. Don't bury inline. ✅ Incorporated

10. **Budget $10-15/mo Railway** — signal-cli-rest-api is Java, memory-hungry. Plus $5-10/mo Claude API. ✅ Incorporated

### Five Highest-Risk Decisions

1. Claude API as sole router → mitigated with two-tier fast-path/slow-path
2. Google Sheets with no caching → mitigated with in-memory cache
3. Sheet edit sync via diffing → mitigated with proactive sync before briefings (simpler than full polling)
4. Memory file with no size management → mitigated with 2KB cap + grooming compression
5. Reminders stored only in-process → mitigated by persisting to datastore, polling on cron tick
