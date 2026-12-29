# Product Requirements Document
## Marnie — Personal Task Assistant
**Version:** 1.3 — Draft for Review  
**Date:** March 30, 2026  
**Status:** Pre-build review  

---

## 1. Overview

Marnie is a personal task management system built around a Signal bot that acts as an intelligent daily assistant. It maintains a master list of all personal (non-work) tasks, learns behavioral patterns over time, and proactively helps the user stay focused on the right things each day.

The system is deliberately personal-only. Work task tracking is handled separately.

---

## 2. Design Principles

**Low friction above all** — the system should require less effort than the problem it solves. Every interaction should feel faster than the alternative.

**Lives where the user already is** — Signal, not a new app to open. The bot meets the user in their existing workflow.

**Gets smarter over time** — learns patterns, preferences, and behaviors from real usage without requiring explicit configuration.

**Honest audit trail** — a complete log of all activity, not just current state. Every event is logged regardless of how it originates.

**Data privacy by default** — the user's personal data stays on infrastructure they control. No third-party services receive task data unless explicitly required. The system is designed with the minimum data footprint necessary. Access to the Google Sheet and server is private and credential-protected.

**Simplicity over cleverness** — no accidental complexity. Every architectural decision should be the simplest thing that works. If two approaches solve the same problem, choose the one with fewer moving parts. Complexity is only introduced when there is a clear, specific reason for it.

---

## 3. Architecture

### 3.1 Components

| Component | Role |
|---|---|
| Signal bot | Primary conversational interface |
| Node.js server | Message routing, cron jobs, data layer |
| signal-cli-rest-api | Signal API bridge (Docker) |
| Claude API (Sonnet) | Intelligence layer — triage, briefings, pattern recognition, conversation |
| Google Sheets | Visual dashboard and source of truth (v1 scaffolding) |
| Markdown memory file | Bot's running interpretation of the user's patterns and preferences |

### 3.2 Hosting

**Railway** (~$5/mo). Always-on Node.js service with Docker support. Simple deployment from a GitHub repo.

### 3.3 Data Layer

**Google Sheet — Tab 1: Task List (live state)**

| Column | Description |
|---|---|
| ID | Unique task identifier (auto-generated, never reused) |
| Area | Top-level life category (Health, Hobbies, House, Misc — extensible) |
| Project | Sub-grouping within an Area (optional) |
| Task | Task description |
| Priority | High / Normal / Someday |
| Due Date | Optional hard deadline |
| Status | Todo / In Progress / Done / Deferred |
| Skip Count | Number of times surfaced in a briefing but not completed |
| Last Suggested | Timestamp of last time bot included this task in a briefing |
| Date Added | Timestamp when task was first created |
| Date Completed | Timestamp when task was marked done (blank if incomplete) |
| Recurrence | Optional — Daily / Weekly / Monthly / None |
| Estimated Effort | Optional — Low / Medium / High (effort required, used for triage) |
| Notes | Freeform context and memory specific to this task (e.g. "waiting on a quote") |

**Notes on key columns:**
- **Notes** — task-specific memory. The bot reads and writes this field to accumulate context about individual tasks over time. The user can also edit it directly.
- **Recurrence** — recurring tasks (e.g. monthly filter change) auto-regenerate on completion rather than requiring manual re-entry.
- **Estimated Effort** — enables smarter triage. On a low-effort day the user can ask for easy wins; on a focused morning the bot surfaces high-effort tasks.
- **Date Added / Date Completed** — essential for pattern analysis (how long do tasks sit before completion? which Areas have the longest lag?).

**Google Sheet — Tab 2: Activity Log (append-only)**

Every event is logged chronologically. This tab is written to exclusively by the bot and never edited directly. New or unrecognized event types are always logged using the `unknown_event` catch-all — nothing is ever dropped because the event type wasn't anticipated.

Columns: `Timestamp | Event Type | Task ID | Task Name | Details | Source`

**Event types (non-exhaustive):**

| Event Type | Description |
|---|---|
| task_added | New task created |
| task_completed | Task marked done |
| task_deferred | Task explicitly pushed to later |
| task_skipped | Task surfaced in briefing, not acted on |
| task_edited | Task modified (via bot or manual edit scan) |
| task_deleted | Task removed |
| reminder_set | Time-triggered reminder scheduled |
| reminder_fired | Reminder message sent to the user |
| briefing_sent | Morning briefing delivered |
| briefing_skipped | Morning briefing skipped due to system failure |
| feedback_given | The user gave the bot an explicit behavioral instruction |
| manual_edit_detected | Bot detected a direct sheet change during a diff scan |
| undo_performed | The user corrected a bot action |
| error | System error — includes component, error details, and resolution outcome |
| unknown_event | Catch-all — always logged, never dropped |

**Source field values:** `bot_initiated | user_message | manual_sheet_edit | system`

**Markdown Memory File (server-side)**

The bot's distilled interpretation of the user's behavior. Lives on the server. Read at the start of every significant interaction. Updated after grooming sessions, weekly reviews, and explicit feedback from the user. Never edited directly by the user — written only by the bot.

```
## Preferences
- <example preference>
- <example preference>

## Patterns
- <example pattern>
- <example pattern>

## Feedback history
- YYYY-MM-DD: <example feedback>

## Areas
- Health, Hobbies, House, Misc (add more as needed)
```

### 3.4 Migration Path

Google Sheets is v1 scaffolding only. Once real usage patterns are established the system will migrate to a proper database (SQLite or Supabase) and a custom-built web UI.

**The data access layer is abstracted from day one** — all reads and writes go through a single `datastore.js` module. Swapping Sheets for a database means changing one file, not the whole codebase.

---

## 4. Task Hierarchy

```
Area (e.g. House)
└── Project (e.g. Repairs) — optional
    └── Task (e.g. Schedule plumber)
```

Initial Areas: Health, Hobbies, House, Misc. New Areas can be added at any time by texting the bot or editing the sheet directly.

---

## 5. Communication Model

The user communicates with the bot in natural, conversational language. No rigid command syntax is required — loose conventions develop organically over time. The bot is conversational and will ask follow-up questions when something is ambiguous or when more context would improve its response.

**Ambiguity resolution order:**
1. Recency — what was suggested or discussed most recently?
2. Fuzzy matching — approximate string match against task list
3. Conversation context — infers from recent exchanges in the session
4. Ask once — a single clarifying question if genuinely unclear; remembers the pattern going forward

**Undo / correction mechanic:**
If the bot takes an action the user didn't intend, the user can say "undo", "wait, not that one", or similar. The bot reverses the last action, logs the correction in the activity log, and confirms what it undid.

**Direct sheet edit flow:**
The user edits the sheet directly when needed. When finished, they text the bot ("done editing" or similar). The bot diffs the current sheet state against its last known snapshot, logs every detected change in the activity log, and confirms what it found. If a change is ambiguous — a cell was edited but the intent isn't clear — the bot asks the user what the change was for before logging it.

---

## 6. Error Handling

The system is designed to fail gracefully and keep the user informed without being noisy. All errors are logged in the activity log with component, error details, and resolution outcome.

### 6.1 General Failure Behavior

For any failed operation (Google Sheets write, Claude API call, reminder delivery):

1. **Retry silently** — attempt the operation up to 3 times with exponential backoff
2. **Queue and retry** — if retries fail, queue the action locally on the server and retry when the service comes back online
3. **Notify the user** — if the failure persists or affects something time-sensitive, send a Signal message explaining what failed and what the bot is doing about it

The user is never silently left without a response. If the bot can't complete an action, it says so.

### 6.2 Google Sheets Unavailable

- Retry up to 3 times with backoff
- If still failing, queue the write locally and flush to the Sheet when connectivity is restored
- Notify the user if a write has been queued for more than 5 minutes
- Read operations that fail after retries cause the dependent action to be skipped, with the user notified

### 6.3 Claude API Unavailable

- Retry up to 3 times with backoff
- **Morning briefing:** If still down after retries, skip the briefing and notify the user: "Claude API is currently unavailable — skipping today's briefing. Your task list is up to date in the sheet." Log as `briefing_skipped`.
- **Conversational responses:** Notify the user the AI is temporarily unavailable; queue any task capture or completion actions locally and flush when restored
- **Non-time-sensitive operations** (memory file updates, pattern analysis): Defer silently and retry later; no notification needed unless failure persists beyond 1 hour

### 6.4 Signal Delivery Failure

- Retry delivery up to 3 times
- Log the failure; no further action (can't notify the user via Signal if Signal itself is down)

### 6.5 Server Errors

- Unhandled exceptions are caught at the top level, logged, and the server restarts automatically
- The user is notified via Signal when the server restarts unexpectedly

---

## 7. User Flows — V1 Scope

### 7.1 Daily 9am Briefing (bot-initiated, every day)

**Trigger:** Cron job at 9am daily  
**Bot behavior:**
- Pulls task list from Google Sheet
- Reads memory file for preferences, patterns, and effort signals
- Selects 3–10 tasks based on due dates, priority, estimated effort, and skip history
- Small quick tasks (move car, reply to text) are included and labeled as lightweight so they don't inflate perceived workload
- Includes a secondary "consider also" section for items on the near horizon
- Sends a single conversational Signal message

**Example message:**
```
Good morning! Here's your focus for today:

1. Return library books (Misc — due today)
2. Call plumber (House — overdue)
3. Move car by 6pm (House — quick)
4. Compare paint colors (House)
5. Water plants (House — quick)

Also on your radar this week:
— Replace air filter due Friday
— Sort old photos (someday, getting stale)

Reply with a number to mark done, or just chat.
```

**Completion — primary:** Reply with task number(s) — "1", "2 3", "1 and 3"  
**Completion — fallback:** Natural language — "done with the plumber thing", "finished the quick ones", "knocked out everything except the plants"

---

### 7.2 Quick Capture (anytime, user-initiated)

**Trigger:** The user texts anything task-shaped  
**Bot behavior:**
- Recognizes task-shaped language and logs to Sheet immediately
- Infers Area and Project from context, or asks once if unclear
- Confirms capture with a brief acknowledgment

**Examples:**
```
User: "add: call plumber, someday"
Bot: "Got it — added to House, someday priority."

User: "I need to clean out the shed at some point"
Bot: "Want me to add that to House / someday?"

User: "move car by 6pm"
Bot: "Added to House. I'll remind you at 6pm."
```

**Spontaneous completion logging:**
```
User: "just finished fixing the shelf"
Bot: "Nice — that wasn't in your task list. Do you want me to add it to your history?"
```

---

### 7.3 On-Demand Triage (anytime, user-initiated)

**Trigger:** The user asks what to work on  
**Trigger phrases:** "what should I work on now?", "what's next?", "give me something easy", "I have a focused hour"  
**Bot behavior:**
- Considers time of day, completions so far today, upcoming due dates, estimated effort tags, and memory file patterns
- Returns 1–3 context-aware suggestions with brief reasoning
- Never repeats tasks already completed today
- Responds to effort signals — "give me something easy" surfaces Low effort tasks; "I have a focused hour" surfaces High effort tasks

---

### 7.4 Explicit Feedback (anytime, user-initiated)

**Trigger:** The user gives the bot a direct behavioral instruction  
**Examples:** "stop suggesting chores in the morning", "don't remind me about X more than once a week"  
**Bot behavior:**
- Confirms the feedback in plain language
- Immediately updates the markdown memory file
- Applies the preference in all future interactions
- Logs the feedback in the activity log

---

### 7.5 Reminder Flow (time-triggered)

**Trigger:** The user sets a time-sensitive reminder via natural language  
**Examples:** "move car by 6pm", "call the bank before 5", "remind me about the plumber tomorrow morning"  
**Bot behavior:**
- Parses time and task from natural language
- Schedules a job on the server
- Sends a Signal message at the specified time
- Logs both reminder_set and reminder_fired events in the activity log

---

### 7.6 Undo / Correction

**Trigger:** The user says "undo", "wait, not that one", "that was wrong", or similar  
**Bot behavior:**
- Reverses the most recent action (task completion, capture, edit, etc.)
- Logs the undo_performed event with before/after state
- Confirms plainly what it undid
- Asks for clarification if needed before taking corrective action

---

### 7.7 Direct Sheet Edit Sync

**Trigger:** The user texts "done editing", "just updated the sheet", or similar  
**Bot behavior:**
- Diffs current sheet state against last known snapshot
- Logs every detected change (task_edited, task_added, task_deleted)
- For ambiguous changes, asks the user one question before logging
- Sends a summary of all changes detected

---

### 7.8 Sunday Grooming Reminder (bot-initiated, noon)

**Trigger:** Cron job every Sunday at 12:00pm  
**V1:** Simple nudge to open the sheet and do a review  
**V2:** Full interactive grooming session via chat — bot walks through stale, overdue, and unclear tasks and helps reprioritize

---

## 8. Intelligence Layer — How the Bot Learns

**Pattern recognition** — tracks skip counts, completion rates by Area, time-of-day patterns, and estimated effort correlations. Distills observations into the memory file after grooming sessions and weekly reviews.

**Explicit feedback** — the user can instruct the bot to change behavior at any time. Applied immediately, logged always.

**Conversational memory** — within a session the bot maintains full context of the conversation and refers back to earlier exchanges naturally.

**Task-level memory** — the Notes column on each task accumulates context over time. The bot reads and updates it as relevant details emerge (e.g. "part is on order").

**Effort-aware triage** — over time the bot learns which types of tasks the user completes in which conditions and factors that into suggestions without being asked.

---

## 9. Data Privacy

- All task data lives in the user's own Google Sheet (their Google account) and on their own Railway server
- The Claude API receives task context and the memory file. Briefings send all active tasks; edits send the task list so Claude can match the right one
- The Signal bot handles messages only between the user's phone number and the bot's registered number
- No analytics, no third-party logging, no data sharing
- The memory file is stored on the server and included in Claude API calls
- All credentials (Google Sheets API key, Anthropic API key, Signal registration) are stored as environment variables, never in code

---

## 10. Out of Scope — V1

- Interactive grooming session via chat (v1 is a simple Sunday reminder)
- Weekly review mode
- Mid-day nudge if no completions logged
- Retroactive capture prompt during review
- Custom web UI
- Database migration from Google Sheets
- Multi-user support
- Work task integration

---

## 11. Resolved Configuration

| Decision | Resolution |
|---|---|
| Sunday grooming reminder time | Noon (12:00pm) |
| Initial Areas | Health, Hobbies, House, Misc (extensible) |
| 9am briefing cadence | Every day including weekends |
| Signal account | TBD — the user registers a number |
| Server provider | Railway (~$5/mo) |
| Server language | Node.js |
| Briefing task range | 3–10 tasks |

---

## 12. Open Questions

- What phone number / Signal account will the bot use?

---

## 13. V1 Build Checklist

- [ ] Server setup (Node.js on Railway + signal-cli-rest-api via Docker)
- [ ] `datastore.js` — abstracted data access module (Google Sheets API, read/write task list + activity log)
- [ ] Snapshot module — stores last known sheet state for diff comparisons
- [ ] Message router — intent classification (capture, complete, triage, feedback, reminder, undo, sync, conversational)
- [ ] Error handling module — retry logic, local queue, failure notifications
- [ ] 9am briefing cron job
- [ ] Sunday noon grooming reminder cron job
- [ ] Reminder scheduler (time-triggered messages)
- [ ] Claude API integration (briefing generation, triage, conversational responses, feedback processing)
- [ ] Memory file read/write module
- [ ] Completion handler (numbered primary + natural language fallback)
- [ ] Undo handler
- [ ] Direct sheet edit diff + sync handler
- [ ] Activity log append module (catch-all logging — no event ever dropped)
