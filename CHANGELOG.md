# Changelog

## Unreleased — 2026-12-29

### Implemented locally

- Capture a local workout day and start instant at each manual or planned start. Reopen active metadata from Dashboard, show a read-only date and retain the day through draft saves, recovery and completion. Count seven local calendar days.
- Reject unknown workout dates and concurrent save attempts. Carry local rotation information into matching cloud restores.
- Centralize standard volume and personal-record calculations. Add isolated Node regression tests and mock RPC checks.
- Document setup, architecture, upgrade safety, QA and backlog. Add environment placeholders and scoped snapshot ignores.

- Recover missing dates from matching cloud metadata or an explicit selection. Keep valid workout dates locked.
- Separate PRs by exercise ID and side, preserve winning name snapshots and isolate unidentified records.
- Repair manifest start URL, scope and install icons. Keep open sessions on the current worker through updates.
- Stage index-only removal of 17 backups and archives. All local hashes verified unchanged.

- Read unilateral history and previous measurements without enabling side writes. Reject ambiguous legacy save replies and keep v2 out of client rotation retries.

### Prepared for review

- Integrated unilateral recording, account preferences, pending recovery, explicit removals and versioned rotation behind a disabled switch. Added legacy retry warnings and preservation checks for the proposed upgrade. No migration or activation. See [tracking](docs/UNILATERAL.md) and [QA](docs/QA.md).

## 2026-12-30

- Rehearsed both migrations on IronLog-Test. Fixed restricted writer identity lookup in a follow-up migration and added a postflight dependency check. DB-01 through DB-15 passed with synthetic fixtures. Applied both migrations in production and enabled versioned saves after all baseline fingerprints matched.
