# IronLog backlog

Status reflects repository work, not production rollout. See [QA](QA.md) for evidence.

## Completed

- Existing standard logging, exercise creation, kg/lbs, account-scoped local drafts, cloud resume, history, previous performance, plans, rotation, progress and body weight screens.
- DEV-001 Node tests. DEV-005 migration process. DEV-006–007 setup and architecture corrections. DEV-008–009 ignore rules and environment template. DEV-010–012 QA, backlog and changelog.

- Date recovery for undated drafts, PR grouping by stable ID and side, and scoped PWA icons and launch paths are implemented locally.

## In progress

- DEV-002 Local workout start capture and date preservation implemented. Isolated API recovery and rotation passed. Verify on physical devices.
- DEV-003 and DEV-004 are enabled. Physical-device QA remains pending.

## Proposed improvements

- Exercise-specific PR and estimated 1RM charts, rest timer, measurement logs and richer muscle-group analytics.
- Review editable history separately against completed-workout guards.

## Deferred

- Unfinished workout notifications and reminders.

## Technical debt

- Verify iOS installation and service worker updates on a physical device. Local manifest resolution and Chrome registration passed.
- Rehearse DB-01 through DB-15 including effective privileges, payload-bound receipts, explicit child removals, rotation step versioning and old-client coexistence. The live app still uses v1.
- The 17 approved snapshots and archives were removed from the Git index only. All local hashes match. No history rewrite or commit.
