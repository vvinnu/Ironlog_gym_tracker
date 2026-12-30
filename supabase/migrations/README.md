# Incremental upgrades

Use YYYYMMDD_NNN_description.sql in sequence. Files here are proposals until an approval and application record identifies the target, revision, operator, timestamp and validation result. No automatic runner is configured. Never reset a database or execute the master schema as an upgrade. The seed file is separate.

1. Compare the target schema export, grants, triggers, policies and RPC definitions with the repository. Prepare an additive, backward-compatible transaction and document lock time, storage, rollback and client compatibility. Review the diff and recovery plan with the owner.
2. Obtain explicit approval before any SQL, including verification queries or isolated rehearsal. Confirm a recoverable backup and rehearse restoration on an isolated target. Use synthetic fixtures for tests. Never run regression tests on production.
3. Rehearse old and new clients, concurrent and repeated saves, failed transactions, ownership and completed-row guards. Compare pre/post counts and historical values. Record failures in QA. Seek separate explicit approval for each target and for enabling dependent client changes.
4. Apply the approved revision once in a maintenance window. Stop on error. Roll back the open transaction on failure. After commit, disable affected writes, preserve new data and seek approval for a corrective migration or recovery from a verified isolated restore. Never discard user rows.
5. Record results and obtain explicit approval to mirror approved definitions in the master schema. Compare clean-install definitions with upgraded definitions before release. Never edit an already applied migration.

## 20261229_001_unilateral_sessions.sql

Applied once each to IronLog-Test and production. Requires the following identity correction before writes. Adds nullable started_at, card and set modes, side measurements and generated kilograms. Replaces the set-presence constraint in the same transaction. Check for existing unit mismatches before adding the composite foreign key. Generated columns can rewrite the sets table and the new unique key requires index space. Review lock duration and disk headroom.

The v2 RPC accepts p_context with session and request UUIDs and an expected revision. It serializes writes on the workout, captures nullable plan, rotation and start snapshots, writes owned preferences and conditionally advances the rotation within completion. Existing clients keep their UUID response but cannot edit a v2 draft. Legacy first inserts lack a stable retry ID. No historical metadata is inferred.

Review the [verification guide](../verification/README.md) and [integration plan](../../docs/UNILATERAL.md) before considering approval. See the two-file order and verified hashes in section 5 of the verification guide.

## 20261230_001_writer_identity.sql

Applied to production following successful rehearsal on IronLog-Test after the managed service declined auth schema USAGE for the writer. SQLSTATE 42501 occurred during worker initialization even with function EXECUTE. This migration binds auth.uid() at definition time in a private SQL invoker function and updates the worker reference. The public RPCs, ownership, RLS and client permissions stay unchanged. The updated postflight checks this dependency. Never enable writes between these migrations.

### Privileges and release considerations

Only the two public RPC wrappers use SECURITY DEFINER. Ordinary authenticated clients lose direct protected writes, so invoker-only public functions could no longer perform saves. The wrappers have empty search paths, fixed version routing and an owner without login, table ownership, inherited membership, superuser or RLS bypass. The private invoker worker checks auth.uid() against the request owner and stored parent. Only this role receives access to the private worker and receipt store beyond the administrative owner. Confirm effective platform grants privately. A managed platform that disallows the ownership transfer or required role grants blocks installation. Never substitute a service role or table owner.

Grant review must include inherited and column privileges, default privileges, schema CREATE, old definer RPCs and privileged service credentials. The script checks key client and writer privileges and fails closed. Confirm no other trusted API can bypass the workflow. Privileged database administrators remain outside client RLS controls. The private receipt ledger stores identifiers and a database-computed SHA-256 per accepted v2 save. No automatic expiry is proposed. Estimate growth, retention needs and the operational cost of retaining retry evidence before approval. Do not log echoed request bodies.

The proposal uses one deferred composite FK for unit and mode changes within the transaction. Test validation at commit. Cards are upserted by session and exercise, sets by card and number with v2 ID checks. Only explicit removal lists may remove existing rows. Legacy callers without removal lists must preserve saved rows. See the verification guide for the complete contract and rehearsal matrix.

Security references include [PostgreSQL function ownership and definer safety](https://www.postgresql.org/docs/current/sql-createfunction.html) and [PostgreSQL grants](https://www.postgresql.org/docs/current/sql-grant.html).

## Pending timed sets and draft validation

`20261230_002_timed_drafts.sql` requires both prior session migrations. It reuses duration_seconds and weight_kg, marks draft rows with draft_only and checks all cards at completion. Do not release the updated logger before the migration passes verification.

After approval, rehearse on IronLog-Test with synthetic records. Compare existing rows across all original columns before and after migration. Follow the timed checks in docs/QA.md and independently submit incomplete completion requests through the RPC. Verify rejection leaves the draft, revision and rotation unchanged. Correct the sets, complete once and check that no completed set has draft_only enabled. Confirm completed records remain immutable.

## Pending cloud draft deletion

20261230_003_delete_draft.sql requires the prior session migrations. Only the authenticated RPC can request a draft deletion. The writer checks owner, status and revision on the locked row. Existing foreign keys cascade to exercises and sets. The private reservation table stores one UUID per new workout and reserves older IDs on deletion, blocking stale inserts even with a fresh request ID. No workout is removed by applying the migration. Rehearse the focused checks in docs/QA.md after approval before releasing the UI.
