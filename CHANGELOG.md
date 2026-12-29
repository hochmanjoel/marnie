# Changelog

All notable user-facing changes to this project. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project adheres to calver (`YYYY.MM.DD`) for the version in `package.json`, bumped on deploy.

Newest entries at the top. "Unreleased" accumulates changes until the next release tag.

---

## [Unreleased]

### Added
- `TASK_AREAS` env var sets the task areas Claude can assign (default `Health,Hobbies,House,Misc`).

### Changed
- Dates, prompts, and cron jobs all use the `TZ` env var, which now defaults to `UTC`.

### Security
- Sheet writes are stored as literal text, so a task starting with `=` can't run as a formula.
- Logs no longer include message text, task names, or the user's Signal UUID.
- Edits proposed by Claude are checked against allowed fields and values.
- The local Signal API binds to `127.0.0.1`, and `.dockerignore` keeps credentials and data out of images.

### Fixed
- Webhook auth now keys off a configured `USER_SIGNAL_UUID` env var instead of trying to learn the user's UUID from the first message's `sourceNumber`. Signal sealed-sender delivery leaves `sourceNumber` null on fresh bot accounts, which previously caused every inbound message to be silently dropped after a re-registration. See [DECISIONS.md](DECISIONS.md).
- Morning briefing no longer truncates mid-response. `chat()` now accepts a per-call `maxTokens` and the briefing requests 2048, lifting the previous 300-token cap that was clipping the JSON envelope on long briefings.

---

## [2026.04.19] — 2026-04-19

### Added
- `pf <note>` shorthand to log product feedback to a dedicated `Product feedback` section in `memory.md`, separate from runtime preferences.
- `pf list` to read back the product-feedback log.
- `help` / `?` command — quick cheat sheet of available commands.
- `version` command — surfaces the current build's calver.

### Changed
- Morning briefing numbered references now resolve via Claude's structured output, so reply numbers reliably map to the task Claude actually put first.
- Health check endpoint at `/v1/health` for Railway.

### Removed
- **Reminder handler** — time-based nudges ("remind me to move the car at 6pm"). Overlapped with iOS Reminders/Siri; dropped in favor of due-date-on-task.
- **Triage chat** — "what should I work on?" duplicated the morning briefing.
- **Skip-count tracking** — integer of how often a task was surfaced but not completed. Signal was too blunt; see `RESEARCH.md`.
- **Pattern detection** — auto-writes about skipped areas / completion hours / stale tasks into `memory.md`. High noise, never changed behavior.
- **Recurring task regeneration** — auto-cloned a Done recurring task as a new Todo. No recurring tasks in active use.
- **Catch-up briefing on restart** — if the server started after 9am and today's briefing hadn't fired, it'd fire now. Added complexity for a rare case.
- `Estimated Effort` column from the task sheet — never populated in practice.

---

## [2026.04.08] — 2026-04-08 (no version bump; deploy infrastructure)

### Added
- Production deployment on Railway via `Dockerfile` (oven/bun:1-alpine) and `railway.toml`. Volume at `/app/data` persists `memory.md`, `snapshot.json`, and the activity-log buffer across deploys.

---

## [2026.04 — initial development] (pre-versioning)

### Added
- Project scaffold, Signal echo bot over signal-cli REST API, Google Sheets datastore with two tabs (Task List, Activity Log).
- Claude integration (`chat`, `classifyIntent`, `extractTaskDetails`), capture and completion flows, 9am daily briefing with numbered reply support.
- Intelligence layer, polish, and hardening — `memory.md`, fast-path router, retry-with-backoff, snapshot-diff sync.
- UX fixes, additional backlog features, codebase comments.
- Production readiness — graceful SIGTERM, log buffering, error classification.
- Test suite expansion and quality fixes (65 tests across fast-path, format, logger, memory, router, webhook).

---

<!-- Released versions go here, newest first, using the same section headers. -->
