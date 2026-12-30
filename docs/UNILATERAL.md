# DEV-003 / DEV-004 tracking integration

The logger, plans, draft recovery and transport share SESSION_V2 in src/utils/sessionV2.js. Production uses v2 after both approved migrations passed verification.

## Conversion contract

- Use one mode per exercise card. Default to standard and lbs when there is no preference. Enabling unilateral selects shared weight. Local or cloud draft state takes priority over preferences.
- Standard to shared keeps weight. If reps exist, ask whether to assign them to left, right or both. Never infer how historical reps were distributed. For separate weights copy the shared load to both inputs.
- Shared to separate copies weight to both sides and preserves reps. Separate to shared accepts identical weights (including two blanks). For unequal or partially blank weights require explicit left or right selection after showing the values. Cancel preserves all rows.
- Unilateral to standard requires an explicit side for existing reps and for unequal loads. Preview what will be removed, let the user cancel, and keep the original rows until all conflicts are resolved. Compare unrounded loads.
- Copy previous sets in the recorded mode with replacement confirmation. For a different target mode use the same conversion flow or explicitly adopt the previous mode. Show missing values as blanks. Preserve entered units and convert from source values for each display change.

## Release and recovery

1. Both migrations passed isolated rehearsal and production postflight. See [verification](../supabase/verification/README.md).
2. Close older tabs and reopen the installed app before logging. Previous clients cannot display side volume reliably or edit versioned drafts. Check history before retrying uncertain v1 inserts.
3. The editor uses stored draft values, then owned preferences for new cards, then previous performance, then standard and lbs. It retains target counts and optional metrics. Replacement and removal record persisted IDs. Clearing a stored row requires explicit removal.
4. sessionRecovery.js persists the exact request before transmission and compares the echo and revision. A confirmed draft is read back for card and set IDs. Completion refreshes server rotation state without a legacy advance. A missing original generation requires explicit consent to save without advancement.
5. After interruption use Retry pending save on the same account. A different cloud revision needs comparison. Keep local entries and review cloud archives the request under the account/session conflict key and unlocks editing. Check cloud drafts and history before further saves. Copy unsaved differences privately before confirming cloud replacement. No automatic merge across competing versions. Browser storage is device-local and clearing it loses unsynced changes.
