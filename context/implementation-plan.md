# Marnie — Implementation Plan

## Context

Marnie is a greenfield personal task management system built around a Signal bot. It maintains a master task list in Google Sheets, uses Claude for intelligence (triage, briefings, NLP), and is hosted on Railway. The PRD is at [context/marnie-prd-v1.3.md](context/marnie-prd-v1.3.md). This plan breaks the V1 build into 7 independently testable chunks so the user can verify each before moving on.

---

## Key Architectural Decisions

These decisions cut across the entire plan and inform every phase:

1. **Deploy early, not last.** The echo bot goes to Railway in Chunk 1. All subsequent development happens against the real deployed environment. No "works locally, breaks in prod" surprises.

2. **Two-tier message routing.** Fast-path pattern matching handles ~60-70% of messages (numbers, "add:", "undo", "done editing") at zero latency/cost. Claude handles ambiguous/conversational messages. The bot stays functional even when Claude is down.

3. **Domain-shaped datastore interface.** The abstraction layer exposes `getTasksByFilter(filter)`, `updateTask(id, changes)`, etc. — not sheet-shaped operations. The Sheets implementation does batch reads internally, but callers never know. This is what makes the DB migration mechanical.

4. **In-memory Sheet cache (30-60s TTL).** Avoids redundant 200-800ms API calls during message clusters. Invalidated on writes.

5. **Serialized Sheet operations.** An async mutex per tab prevents race conditions on concurrent reads/writes and ensures activity log appends are never lost.

6. **Railway volume for `/data`.** The `memory.md`, `queue.json`, and `snapshot.json` files must survive deploys and restarts. Railway's ephemeral filesystem would wipe them otherwise.

7. **Conversation session state.** A message buffer (last N messages with timestamps, cleared after inactivity timeout) is defined before the router, not after. This is what gives "yes" meaning when it follows a question.

8. **Memory file size cap (~2KB).** Pruned/summarized during grooming to prevent unbounded growth eating the Claude context window.

9. **Prompts live in `src/prompts/`.** Separate template files for system prompt, briefing, intent classification, triage, and conversation. These are the real business logic and will be iterated more than any code.

10. **Budget ~$10-15/mo for Railway** (signal-cli-rest-api is a Java app, memory-hungry) + $5-10/mo for Claude API.

---

## Project Structure

```
marnie/
├── context/                     # PRD and design docs (exists)
├── src/
│   ├── index.ts                 # Entry point — Bun.serve() bootstrap + SIGTERM handler
│   ├── config.ts                # Env var loading + validation
│   ├── signal/
│   │   ├── client.ts            # fetch() calls to signal-cli-rest-api
│   │   └── webhook.ts           # Incoming message handler + deduplication
│   ├── datastore/
│   │   ├── index.ts             # Domain-shaped abstraction boundary
│   │   ├── sheets.ts            # Google Sheets implementation + in-memory cache
│   │   ├── snapshot.ts          # Last-known sheet state for diffing (persisted to volume)
│   │   └── types.ts             # Task and ActivityEvent TypeScript interfaces
│   ├── claude/
│   │   └── client.ts            # Claude API wrapper — assembles context, manages token budget
│   ├── prompts/
│   │   ├── system.ts            # Base system prompt (persona, style, memory)
│   │   ├── classify.ts          # Intent classification prompt
│   │   ├── briefing.ts          # Briefing generation prompt
│   │   ├── triage.ts            # Triage suggestion prompt
│   │   └── extract.ts           # Task/time extraction prompts
│   ├── router/
│   │   ├── index.ts             # Two-tier dispatcher (fast-path + Claude fallback)
│   │   ├── fast-path.ts         # Pattern matching for obvious intents
│   │   └── intents.ts           # Intent enum + metadata
│   ├── conversation/
│   │   └── state.ts             # Session buffer (last N messages, inactivity timeout)
│   ├── handlers/
│   │   ├── briefing.ts          # Morning briefing
│   │   ├── capture.ts           # Quick task capture
│   │   ├── complete.ts          # Task completion (numbered + NL)
│   │   ├── triage.ts            # On-demand triage
│   │   ├── feedback.ts          # Explicit feedback → memory
│   │   ├── reminder.ts          # Reminder scheduling + firing
│   │   ├── undo.ts              # Undo (stack-based + targeted)
│   │   ├── sync.ts              # Sheet edit diff + sync
│   │   └── conversation.ts      # General conversation fallback
│   ├── memory/
│   │   └── index.ts             # Read/write memory file (async-locked, size-managed)
│   ├── scheduler/
│   │   └── index.ts             # Cron jobs + reminder persistence + missed-cron catch-up
│   ├── errors/
│   │   └── index.ts             # Retry (transient vs permanent), local queue, notify
│   └── logger/
│       └── index.ts             # Sequential activity log buffer (wraps datastore)
├── data/                        # Mounted as Railway volume — survives restarts
│   ├── memory.md                # Bot's memory file
│   ├── queue.json               # Local retry queue
│   └── snapshot.json            # Last-known sheet state
├── test/                        # Tests via Bun built-in runner
├── scripts/
│   ├── seed-sheet.ts            # One-time Google Sheet validation
│   └── test-signal.ts           # Manual Signal send/receive test
├── docker-compose.yml           # Local dev: signal-cli-rest-api
├── .env.example
├── .env                         # Gitignored
├── .gitignore
└── package.json
```

## Runtime & Tooling

**Bun** — native TypeScript, built-in fetch/`.env`/test runner/`--watch`/`crypto.randomUUID()`.

## Dependencies (4 packages)

| Package | Why |
|---|---|
| `google-spreadsheet` (v4) | Google Sheets API wrapper — too complex to hand-roll |
| `@anthropic-ai/sdk` | Claude API client |
| `node-cron` | Cron scheduling (9am briefing, Sunday reminder) |
| `fuse.js` | Fuzzy string matching for task name resolution |

## Environment Variables

`PORT`, `SIGNAL_API_URL`, `SIGNAL_BOT_NUMBER`, `USER_PHONE_NUMBER`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEET_ID`, `ANTHROPIC_API_KEY`, `TZ`, `NODE_ENV`

---

## Environments: Test vs Production

All development and testing happens against a **test environment** so that production starts clean and uncluttered.

| Resource | Test | Production |
|---|---|---|
| Railway project | Test project (deploy from `dev` branch) | Production project (deploy from `main` branch) |
| Google Sheet | "Marnie — Test" (separate spreadsheet) | "Marnie — Prod" (clean, created at go-live) |
| Signal number | Same bot number (single number) | Same bot number |
| Railway volume | `/data` on test service | `/data` on prod service (fresh) |
| Memory file | `data/memory.md` (will accumulate test junk) | `data/memory.md` (starts from clean template) |
| `NODE_ENV` | `development` | `production` |

**How this works:**
- Two Railway projects (or two environments within one project), each with their own env vars pointing to the respective Google Sheet ID.
- The same service account has access to both spreadsheets.
- The same Signal number is used for both (only one is active at a time — you switch by redeploying the active environment). Alternatively, during development, local `docker-compose` signal-cli handles test messages while prod Railway handles the real bot.
- `src/config.ts` loads `GOOGLE_SHEET_ID` from env — no code changes needed to switch environments.
- When all chunks are verified against the test sheet, **going to production** means: create the clean prod sheet, set prod env vars, deploy `main` branch, and start using it. The test sheet's clutter never touches prod.

**Git branching:**
- `dev` branch for active development → auto-deploys to test Railway environment
- `main` branch for production → auto-deploys to prod Railway environment
- All chunk verification happens on `dev`/test. Merge to `main` only when a chunk is verified.

---

## Chunks

### Chunk 1: Foundation (scaffold + Signal + Sheets + deploy)

**Goal:** A deployed bot on Railway that echoes messages and can read/write to the **test** Google Sheet.

**External services to set up (guided):**
1. **Google Cloud** — create project, enable Sheets API, create service account, download JSON key
2. **Google Sheet** — create spreadsheet with "Task List" and "Activity Log" tabs + column headers per PRD, share with service account email
3. **Anthropic** — create API key at console.anthropic.com
4. **Signal number** — a dedicated number for the bot
5. **Railway** — create account. Set up **test environment** first: new project with two services (Bun app + signal-cli-rest-api Docker image), provision a volume mounted at `/data`, set "always on". Auto-deploy from `dev` branch. Production environment created at go-live (Chunk 7). Budget ~$10-15/mo per environment.
6. **Docker Desktop** — install if not present (for local signal-cli-rest-api)

**Code:**
- `bun init`, `.gitignore`, install 4 dependencies
- `src/config.ts` — validates env vars
- `src/index.ts` — `Bun.serve()` with `/health` endpoint + SIGTERM handler for graceful shutdown (finish in-flight work, flush pending writes, then exit)
- `src/signal/client.ts` — `sendMessage()` via native `fetch()` to signal-cli-rest-api
- `src/signal/webhook.ts` — incoming message handler, filters to the user's number only, **deduplicates** by message timestamp+sender (keep set of last 100 processed message IDs)
- On startup: poll signal-cli-rest-api receive endpoint for any messages that arrived while server was down
- `src/datastore/types.ts` — `Task` and `ActivityEvent` TypeScript interfaces
- `src/datastore/sheets.ts` — Google Sheets implementation with **in-memory cache** (30-60s TTL, invalidated on writes) and **async mutex** serializing all operations per tab
- `src/datastore/index.ts` — domain-shaped public API:
  - `getTaskById(id): Task`
  - `getTasksByFilter(filter: TaskFilter): Task[]` (filter by status, area, priority, etc.)
  - `addTask(task: Omit<Task, 'id'>): Task`
  - `updateTask(id: string, changes: Partial<Task>): Task`
  - `deleteTask(id: string): void`
  - `appendActivityLog(event: Omit<ActivityEvent, 'timestamp'>): void`
  - `getRecentActivity(limit: number): ActivityEvent[]`
- `src/logger/index.ts` — wraps `appendActivityLog()` with timestamp generation and source field. **Buffers writes sequentially** (in-memory queue, drains one-at-a-time) to prevent concurrent append collisions. Includes `unknown_event` catch-all.
- `scripts/seed-sheet.ts` — inserts test task, reads back, deletes, checks Activity Log
- `.env.example`, `docker-compose.yml`
- Deploy to Railway test environment: connect GitHub repo (`dev` branch), set env vars (pointing to test Sheet), configure signal-cli-rest-api webhook to internal Bun service URL
- `src/config.ts` — include `NODE_ENV` to distinguish environments

**Verify:**
- Locally: `bun run scripts/seed-sheet.ts` → task appears/disappears in **test** Sheet, Activity Log has entries
- Deployed: text "hello" to bot on Signal → receive "Echo: hello" back from Railway test environment

---

### Chunk 2: Brain (memory + Claude + router + conversation state)

**Goal:** Messages are classified by intent and dispatched to stub handlers. The bot can read/write its memory file and maintain conversation context.

**Code:**
- `data/memory.md` — initial template from PRD (Preferences, Patterns, Feedback history, Areas)
- `src/memory/index.ts` — `readMemory()`, `getSection()`, `updateSection()`, `appendToSection()` via `Bun.file()`/`Bun.write()`. **Async-locked** to prevent concurrent read/write corruption. Target size ~2KB; will add summarize/compress in grooming (later chunk).
- `src/prompts/system.ts` — base system prompt (Marnie persona, communication style, current date, memory file contents)
- `src/prompts/classify.ts` — intent classification prompt
- `src/prompts/extract.ts` — task detail and time reference extraction prompts
- `src/claude/client.ts` — Claude API wrapper:
  - `chat(systemPrompt, userMessage, history)` — general conversation
  - `classifyIntent(message, recentContext)` — returns intent enum
  - `extractTaskDetails(message)` — returns structured task fields
  - `extractTimeReference(message)` — returns parsed datetime
  - Assembles context per-call: pre-filters task data by operation type, includes memory file, respects token budget per interaction type
  - Wraps calls with retry (transient errors only)
- `src/conversation/state.ts` — session buffer: stores last N messages with timestamps, clears after inactivity timeout (e.g., 30 min). Gives meaning to follow-up messages ("yes", numbered references, etc.)
- `src/router/fast-path.ts` — pattern matching for obvious intents:
  - Numbers after a recent briefing → completion (with **2-3 hour expiry** on numbered references, then confirm)
  - `"add:"` prefix → capture
  - `"undo"` / `"wait"` / `"not that"` → undo
  - `"done editing"` → sync
  - `"remind me"` → reminder
  - Everything else → Claude classification
- `src/router/intents.ts` — intent enum: `capture`, `complete`, `triage`, `feedback`, `reminder`, `undo`, `sync`, `conversation`
- `src/router/index.ts` — two-tier dispatcher: fast-path first, Claude fallback. Tracks last action for undo. Maintains conversation state.
- **Degraded mode:** when Claude API is unavailable, fast-path intents still work. Non-matchable messages get: "I'm having trouble processing that right now — I've saved your message and will handle it as soon as I can."
- Stub handlers that log intent + reply via Signal

**Verify:**
- `bun test` — unit tests for fast-path patterns (numbers, "add:", "undo", etc.)
- Deployed: text various messages → each replies with correct intent (fast-path or Claude-classified)
- Kill Anthropic API key temporarily → fast-path messages still work, others get degraded-mode reply

---

### Chunk 3: MVP (capture + completion)

**Goal:** The user can add tasks and mark them done. The bot is actually useful.

**Code:**
- `src/handlers/capture.ts`:
  - Receives classified message from router
  - Calls `claude.extractTaskDetails()` to parse task name, area, priority, due date, effort
  - If area is ambiguous, asks one clarifying question (tracked in conversation state)
  - Calls `datastore.addTask()`, `logger.logEvent("task_added", ...)`
  - Confirms via Signal, stores action for undo
- `src/handlers/complete.ts`:
  - **Numbered completion:** match against last briefing's task list (stored in conversation state). Numbers expire after 2-3 hours; after that, confirm before completing.
  - **NL fuzzy match:** use Fuse.js against active tasks. Ambiguity resolution: recency → fuzzy match → conversation context → ask once.
  - **Targeted completion:** "done with the plumber one" uses fuzzy match directly.
  - **Spontaneous completion:** "just finished fixing the shelf" — Claude determines no existing task matches, asks if the user wants to log it retroactively.
  - Updates task status + Date Completed, handles recurrence auto-regeneration
  - Logs `task_completed`, stores action for undo
- **Stale task behavior:** after a task has been skipped N times (4-5), surface it as a triage question ("Still want to keep 'sort old photos', or should I move it to someday/drop it?") rather than labeling it with a skip count.

**Verify:**
- Text "add: call plumber, house, someday" → task in Sheet, Activity Log entry, confirmation
- Text "done with call plumber" → Status=Done in Sheet, Activity Log entry
- Text "add: buy milk" then "undo" → task removed

---

### Chunk 4: Daily Briefing (cron)

**Goal:** At 9am daily, the bot sends a curated task briefing. The user can reply with numbers to complete tasks.

**Code:**
- `src/scheduler/index.ts`:
  - `startCronJobs()` — 9am daily briefing + Sunday noon grooming reminder
  - **Missed-cron catch-up:** on startup, check activity log for today's `briefing_sent` event. If missing and it's past 9am, fire immediately.
  - Reminders also reload from persisted state on startup (for Chunk 5)
- `src/prompts/briefing.ts` — briefing generation prompt
- `src/handlers/briefing.ts`:
  - Fetches active tasks via `datastore.getTasksByFilter()`
  - Reads memory file
  - **Before generating:** diffs sheet against snapshot to detect manual edits since last interaction (proactive sync — replaces reliance on "done editing" as the only sync path)
  - Calls Claude to generate briefing
  - Stores briefing task list in conversation state (for numbered completion)
  - Updates Skip Count + Last Suggested for included tasks
  - Logs `briefing_sent`
  - On failure after retries: sends fallback message per PRD 6.3, logs `briefing_skipped`
- Sunday noon grooming: simple nudge message, no Claude call
- **Reminder interruption handling:** if a conversation is actively happening (recent messages in session buffer), prefix scheduled messages with context: "Quick reminder: move car by 6pm. (Back to what we were discussing...)"

**Verify:**
- Temporarily set cron to 1 min from now → receive briefing on Signal
- Reply "1" → first task marked done
- Reply "2 3" → tasks 2 and 3 marked done
- Restart server after 9am → catch-up briefing fires immediately

---

### Chunk 5: Intelligence (triage + reminders + feedback)

**Goal:** The user can ask for suggestions, set reminders, and teach the bot preferences.

**Code:**
- `src/prompts/triage.ts` — triage suggestion prompt
- `src/handlers/triage.ts`:
  - Fetches tasks + today's activity log
  - Reads memory file
  - Claude generates 1-3 suggestions with reasoning
  - Filters out today's completions
  - Responds to effort signals ("easy" → Low effort; "focused hour" → High effort)
  - **"What's on my plate?" quick status:** compact current task list, faster and shorter than a full briefing
- `src/handlers/reminder.ts`:
  - Claude parses time reference via `extractTimeReference()`
  - **Vague time defaults:** "tomorrow" = 9am next day, "this afternoon" = 2pm, "soon"/"later" = 2 hours, "this weekend" = Saturday 10am. Defaults tuneable via feedback/memory.
  - Genuinely unparseable → ask once
  - **Reminders persisted to datastore** (not setTimeout) so they survive restarts. Scheduler polls for due reminders on a cron tick (every minute).
  - Logs `reminder_set` on creation, `reminder_fired` on delivery
- `src/handlers/feedback.ts`:
  - Claude interprets instruction, determines which memory section to update
  - Calls `memory.appendToSection()` or `memory.updateSection()`
  - Logs `feedback_given`, confirms to the user
- **When bot applies a remembered disambiguation pattern**, occasionally make it visible: "Completing 'plumber' — assuming the repair, not the invoice. Say 'undo' if wrong." (First 2-3 times a pattern is used, then go silent.)

**Verify:**
- Text "what should I work on?" → relevant suggestions
- Text "give me something easy" → low-effort tasks surfaced
- Text "remind me to move the car in 2 minutes" → reminder arrives, Activity Log entries
- Text "stop suggesting health tasks in the evening" → entry in `data/memory.md`, Activity Log entry
- Restart server → pending reminders still fire at correct times

---

### Chunk 6: Polish (undo + sync + conversation + error handling)

**Goal:** Refinements built after real usage reveals what's actually needed.

**Code:**
- `src/handlers/undo.ts`:
  - **Stack-based:** "undo" reverses the most recent action
  - **Targeted:** "undo the plumber one" uses fuzzy match to find the specific action in the undo stack (last 5-10 actions, current day only)
  - Clearly defined: task_completed, task_added, task_edited are undoable. briefing_sent, reminder_fired, memory_updated are not. Bot tells the user: "I can't undo that — the briefing was already sent."
  - Logs `undo_performed` with before/after state (activity log is append-only — no deletion of original entry)
  - Undo stack cleared on restart (acceptable — the user can edit sheet directly for older corrections)
- `src/datastore/snapshot.ts`:
  - `takeSnapshot()` — persists to `data/snapshot.json` (Railway volume)
  - `diffAgainstCurrent()` — returns change array
  - Snapshot taken after every bot write + on startup
- `src/handlers/sync.ts`:
  - **Proactive sync:** diff runs before every briefing and triage response (not only on "done editing")
  - **"Done editing" still works** as an immediate sync trigger
  - Logs detected changes (`manual_edit_detected`, `task_added`, `task_edited`, `task_deleted`)
  - For ambiguous changes, asks the user one question before logging
  - Sends summary
- `src/handlers/conversation.ts`:
  - Pass to Claude with full conversation context + memory + pre-filtered task data
  - Respond conversationally
  - If Claude detects an actionable intent mid-conversation, route to appropriate handler
- `src/errors/index.ts` — built after real failure patterns are observed:
  - `withRetry(fn, opts)` with exponential backoff. **Per-service intervals:** Sheets (1s, 2s, 4s), Claude (5s, 15s, 30s)
  - **Transient vs permanent classification:** 429/503/529 = transient (retry). 401/403 = permanent (notify immediately with actionable message like "Google Sheets credentials may have expired")
  - `LocalQueue` — persists to `data/queue.json` (Railway volume). Flushes on startup + periodic (60s)
  - `notifyUser(message)` — failure notification via Signal

**Verify:**
- Add task → "undo" → removed. Mark done → "undo the plumber one" → correct task restored.
- Edit sheet manually → text "done editing" → receive change summary
- Edit sheet, don't text → next morning briefing detects and reports changes
- Text "how's my week looking?" → conversational summary
- Temporarily break Sheets credentials → see retries, permanent error notification, queued writes

---

### Chunk 7: Hardening + Production Go-Live

**Goal:** Address edge cases, operational concerns, and cut over to a clean production environment.

**Operational hardening:**
- Signal health check: ping signal-cli-rest-api every 60s, log if unreachable, warn if down >5 minutes
- Signal session validation: periodic "send to self" to confirm full pipeline works
- Structured console logging (JSON format) for Railway log capture
- Token usage tracking: log daily Claude API spend
- Message length safety: split Signal messages >2000 chars into multiple sends
- Memory file backup-before-write (keep one previous version)

**Production go-live:**
1. Create "Marnie — Prod" Google Sheet (clean, empty tabs with correct headers)
2. Create production Railway environment (or second project): deploy from `main` branch, set prod env vars (`GOOGLE_SHEET_ID` points to prod sheet, `NODE_ENV=production`)
3. Provision prod Railway volume at `/data`, seed with clean `memory.md` template
4. Merge `dev` → `main`, prod auto-deploys
5. Point signal-cli-rest-api webhook to prod Bun service
6. Send first real message — confirm full pipeline works against clean prod data

**Verify:** 
- Railway logs show structured JSON output
- Split messages render correctly on phone
- Prod Google Sheet is clean — no test data
- 9am briefing fires next morning against prod sheet

---

## Local Dev Workflow

1. `docker-compose up` — starts signal-cli-rest-api on `localhost:8080`
2. Register bot phone number once via signal-cli-rest-api registration API
3. Configure webhook to `http://host.docker.internal:3000/api/signal/webhook`
4. `bun --watch src/index.ts` — server on `localhost:3000` with auto-reload
5. `.env` points to **test** Google Sheet ID — all local dev writes go to test sheet
6. Full loop: the user's phone → Signal → signal-cli → webhook → Bun server → signal-cli → the user's phone
7. After Chunk 1: switch to developing against Railway test deployment directly
8. All chunk verification on `dev` branch / test environment. Merge to `main` only when verified → auto-deploys to prod
