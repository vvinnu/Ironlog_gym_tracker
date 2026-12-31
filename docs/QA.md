# QA cases and execution log

2026-12-29, Windows, Node 26.13.1, Vite 6.4.6. Run `npm test` from the root. Node tests use isolated fixtures and a module hook. Browser checks used temporary headless Chrome profiles, in-memory JSX bundles, mocked auth and data services, and synthetic data. They are one-off scripted checks outside npm test. No production access or real device testing.

| ID | Requirement | Preconditions | Steps | Expected | Actual | Type | Status | Notes |
|---|---|---|---|---|---|---|---|---|
| QA-01 | Baseline build | Existing dependencies | Run npm run build | Bundle | 2063 modules | Build | Passed | Initial sandbox access denied, permitted retry succeeded |
| QA-02 | Standard history | Fixture sets | Run workouts tests | Stable IDs, ordering, 75 kg-reps, peak 15 | Matched | Node | Passed | Five tests before feature edits |
| QA-03 | Dates | Toronto timezone | Cross midnight and DST, restore legacy dates | Retain local day, count seven days, reject unknown | Matched | Node | Passed | Includes offset and invalid day |
| QA-04 | Local resume and logging | Signed-in mock, Dec 31 draft | Start from Dashboard, enter Curl 25 x 12, save exercise then finish | Three rows, same date, reuse ID, open History | Matched, no horizontal overflow | Chrome | Passed | 375 px, simulated session |
| QA-05 | Cloud retry | Dec 30 cloud draft | Resume, save, fail completion once, retry | Restore 25 x 12 and retain date and ID | Error displayed, three matching requests, History opened | Chrome | Passed | Failure before mock success |
| QA-06 | Suggested plan | Two-step rotation | Start suggested plan, log, save and finish | One conditional advance | Three rows, one update to position 2 | Chrome | Passed | Mock only |
| QA-07 | Auth events and discard | Existing qa draft | Discard, restart, emit sign-out and sign-in as other | Fresh day, no other-user draft | Old storage cleared, new day, no transferred metadata | Chrome | Passed | No real credentials |
| QA-08 | Custom exercise | Mock exercise insert | Create Test Lift and log a set | New card and save calls | Test Lift, draft and completion requests | Chrome | Passed | No database |
| QA-09 | Body weight | Mock Progress page | Enter 80 kg and submit | Morning upsert with local date | 80 kg for Dec 29 | Chrome | Passed | Request only |
| QA-10 | Shared and separate | Side fixtures | Serialize and normalize sets, copy, inspect records | 550 and 600 lb-reps converted to kg, one set, independent peaks | Matched | Node | Passed | Simulated generated kilograms |
| QA-11 | Mode safety and units | 320 px isolated editor | Assign both, split, change right to 30, cancel merge, select kg, add set | Keep 25/30, show 11.34/13.61 and four rows | Matched, zero horizontal overflow | Chrome | Passed | Initial field ordering corrected and retested |
| QA-12 | PWA start | Current manifest | Resolve start_url against base, inspect icons | Same origin and install icons | Double slash changes host, no icons | Static | Failed | Pre-existing, outside implementation scope |
| QA-13 | Live account isolation | Approved isolated project, two users | Sign in, reset password, switch users, inspect own and other rows | Only owned private data, no draft leaks | No authorized target | Integration | Blocked | Verify RLS separately |
| QA-14 | Side persistence | Approved migration and integrated client | Log both modes, save and reload across devices, copy history, complete | Modes, units, side PRs and preferences retained | No integrated writes | Integration | Blocked | Check old-client rejection and historical standard rows |
| QA-15 | Retry and concurrency | Approved isolated database | Lose initial response, retry, complete concurrently and retry rotation | One session and one advance | No database exercise | Integration | Blocked | Current first save has no stable key |
| QA-16 | Physical device | Test iPhone and test account | Install, reload after midnight, lose network, retry and verify history | Launch, usable keyboard and no loss | No device run | Manual | Not Executed | Check service worker update |
| QA-17 | Full workflow | Isolated account | Create plan and custom exercise, copy previous sets, change units, complete, check charts and check-ins | History and totals agree after reload | No live run | Manual | Not Executed | Include manual plan and rotation rest step |
| QA-18 | Final verification | Local checkout | Run npm test and npm run build | All tests and build succeed | 18 passed, 2064 modules built | Automated | Passed | No dependencies added |
| QA-19 | Previous performance | 25 lb x 12 fixture | Change to kg and copy | 11.34 kg x 12 | Matched | Chrome | Passed | 375 px |
| QA-20 | Orphan draft | Local cards only | Open and attempt completion | Unknown date and blocked RPC | Warning, zero calls | Chrome | Passed | Retain cards |
| QA-21 | Original bug | Pre-change factory, simulated Toronto times | Start Dec 31 at 23:59 then Jan 3 without reload | Dec 31 and Jan 3 | Both Jan 1 | Baseline | Failed | Fixed in new factory, see QA-03 |

The initial browser harness used classic JSX and failed to render. Using the project's automatic JSX runtime resolved the fixture error. Browser runs do not verify server behavior. Record the date, environment and any changed outcomes on rerun.

## Follow-up cycle, 2026-12-29

Baseline passed 18 tests and the production build. Final npm test passed 26 of 26 and npm run build transformed 2,064 modules in 3.52 seconds. No SQL was executed.

The rows above preserve prior results. QA-22 supersedes QA-20 and QA-25 supersedes the local failure in QA-12. Physical and database checks remain pending.

| ID | Requirement | Preconditions | Steps | Expected | Actual | Type | Status | Notes |
|---|---|---|---|---|---|---|---|---|
| QA-22 | Undated recovery | Local cards only, 375 px | Attempt save, select date, cancel, select and confirm, save exercise and finish | No initial call, preserve cards on cancel, lock date | 10 x 3 retained, both calls used Jan 1 | Mock Chrome | Passed | No real database |
| QA-23 | Delayed completion | Toronto Dec 31 before midnight | Serialize draft, advance three days, recover, fail then retry | Original day, timestamp and UUID preserved | Dec 31 retained when fresh start showed Jan 3 | Node | Passed | Simulated clock and RPC |
| QA-24 | PR identity | Two Curl IDs at 25 and 26 kg | Open Dashboard and Progress | Two separate peaks | Both displayed with no horizontal overflow | Mock Chrome | Passed | 375 px, anonymous rows also unit tested |
| QA-25 | Manifest and worker | Built assets under Pages path | Resolve manifest, decode icons and register worker with stored marker | Same base, 192 and 512 icons, retained marker | Active worker at project scope, marker unchanged | Local Chrome | Passed | Built assets in fixture, no live Pages deployment |
| QA-26 | Replay and rotation context | Isolated v2 fixtures | Serialize request, simulate lost replies and ownership conflicts | Reconcile by ID, revision and status | Matched | Node | Passed | No SQL or live v2 activation |
| QA-27 | Database rehearsal | Approved disposable environment | Execute DB-01 through DB-12 per verification guide | All policies and transaction invariants hold | No approved environment | Integration | Blocked | See ../supabase/verification/README.md |
| QA-28 | iPhone update | Approved test deployment and synthetic account | Install from Safari, inspect icon and launch path, start and save draft, close all tabs, reopen after update, switch accounts and check recovery | Correct app scope, no account leak or lost input | No device run | Manual | Not Executed | Check both cold and warm launch |

## Coordinated save review revision

Local results, 2026-12-29. The database cases DB-01 through DB-15 in [the verification guide](../supabase/verification/README.md) supersede the earlier matrix. All remain blocked for actual execution. The first new display test had a Windows encoding mismatch in the expected em dash. Correcting the fixture to use a Unicode escape resolved it.

| ID | Requirement | Preconditions | Steps | Expected | Actual | Type | Status | Notes |
|---|---|---|---|---|---|---|---|---|
| QA-29 | Payload-bound confirmation | Isolated fake transport | Change reps, revision, date, metadata and removal list with reused ID | Reject changed acknowledgements | Matched | Node | Passed | Server receipt behavior untested |
| QA-30 | Pending lifecycle | Fake account storage | Lose response, fail reads and change local input | Keep exact original pending, preserve edits | Matched including account mismatch | Node | Passed | No live network |
| QA-31 | Side hydration and history | Synthetic standard and side rows | Round-trip IDs, optional notes, zero and missing values and view both modes | Preserve fields, show both sides | Matched | Node and Chrome | Passed | 375 px history and previous view, zero horizontal overflow |
| QA-32 | Legacy save and rotation | Standard mock with UUID responses | Resume Dec 30 draft, fail once then retry. Complete separate suggested plan | Same day and ID, one legacy advance | Matched | Chrome | Passed | V2 blocked by client guards |
| QA-33 | Editor | Isolated 320 px fixture | Split, edit, cancel collapse, toggle kg, add set | Preserve 25/30 lbs, four rows | Matched, no overflow | Chrome | Passed | No side writes |
| QA-34 | Regression suite | Existing dependencies | npm test and npm run build | No failures | 32 tests passed, 2064 modules built | Automated | Passed | No SQL executed |

## Integrated editor verification

- 2026-12-29. Node passed 36 of 36 including lost-response replay, identity merge, explicit removal, legacy adoption, storage conflicts and the production-off assertion. Vite built 2069 modules.
- Headless Chrome at 375 px and 320 px used synthetic in-memory services and a test-only build switch. Both restored shared kg preferences, retried a lost response, changed to separate weights, removed a stored set and completed with the retained ID. The suggested workout carried generation 4. No horizontal overflow. The initial mock returned a synchronous object for a preferences query. Corrected the mock to return a promise and reran.
- Production-off mock at 375 px preserved local and cloud dates, handled a failed cloud completion retry and sent one legacy rotation update on the suggested plan. DB-01 through DB-15 and physical-device checks remain unexecuted.

## IronLog-Test rehearsal

2026-12-30. PostgreSQL 17.12 on disposable Supabase. Two synthetic Auth users, two independent sessions for A and one for B, plus anonymous calls. No production connection or production records. Exact [migration hashes and release order](../supabase/verification/README.md#5-production-upgrade-procedure).

The baseline was already installed and the earlier transaction rehearsal rolled back. Resumed from zero users, nine tables and no migration markers. Committed each file once. The first authenticated v1 save failed with 42501 on auth schema resolution. Tested the identity correction inside a rolled-back transaction, then applied it. All nine baseline fingerprints matched immediately after both commits. All original postflight exception queries were empty. The added identity check passed separately after the fixture tests.

| Cases | Observed results after correction |
|---|---|
| DB-01 to DB-03 | Legacy UUID, nested reads, IDs, dates and 300 lb-reps preserved. Omitted metrics survived, explicit null cleared weight and implicit unit change failed. Shared 550 and separate 600, zero, blank, empty card, distinct side records and preference persistence passed. |
| DB-04 to DB-05 | Invalid snapshots rejected with unchanged state. Owner and cross-account reads checked, direct protected writes and anonymous RPCs rejected. Private exercises, plans, measurements and rotations worked. |
| DB-06 to DB-08 | Two waiting backends observed per race. Exact concurrent calls returned 200/200, competing edits and completions 200/400. One revision winner, one rotation advance, no stale replay or duplicate completion. |
| DB-09 | Insert, delete, reorder, plan replacement, successor edit and deactivation invalidated stale suggestions. Blocked completion observed the committed step edit. Wrap and single-step cases advanced once. |
| DB-10 to DB-11 | Invalid context, legacy writes to v2, date changes, reparenting, completed mutations and missing removals rejected. Legacy adoption retained known starts, unknowns, name snapshots, notes, distance and duration. Explicit child and parent removals succeeded. |
| DB-12 | Second-card constraint failure, deferred FK failure at commit and lock timeout rolled back. Observed 545 ms including client round trips for a 350 ms lock timeout. Restored all nine synthetic baseline projections to temporary tables on a separate connection in 976 ms and compared every row. Full managed backup restoration remains an operational release check. |
| DB-13 to DB-14 | One set relationship, both authenticated RPCs, anonymous denial, private schema denial and old/new embeds under both users passed. In-place unit, mode and position edits preserved IDs. Foreign removal IDs failed. |
| DB-15 | Real completed RPC with intentionally discarded reply, simulated offline read, altered echo and storage quota failure retained correct pending state. Exact replay acknowledged once with unchanged graph and rotation. |

Synthetic test fixtures remain in IronLog-Test. Physical devices, cached client rollout and production recovery readiness require separate checks.

## Production verification on 2026-12-30

Both migrations committed in order with writes paused. All nine baseline tables matched, including seven drafts. Postflight returned zero exceptions. Writes resumed and SESSION_V2 was enabled. All 36 tests and the Vite build passed. Physical-device verification is pending.

## Timed sets and incomplete drafts (pending database approval)

- In all four modes, save partial sets, an internal blank row and zero values without a prompt. Reload locally and resume from the cloud separately. Compare missing values, zeros, notes and set order.
- Try both choices when adding another exercise. Complete with collapsed invalid cards. Check set numbers, expansion, scrolling without keyboard focus and highlights clearing after edits. Unused trailing rows should be ignored.
- Check a timed set with zero weight and 01:30 in both units. Verify 90 seconds, preference recovery, history and measurement-only copying. Confirm no reps or volume contribution.

## Cloud draft management and exercise progress

- At 320px and 375px, preview all tracking modes and notes without changing the local workout. Cancel and reject deletion, then verify successful cleanup only for a matching session. Check keyboard operation of Previous Performance.
- After SQL approval on IronLog-Test, race deletion with draft save and completion. Verify stale revisions, completed sessions, anonymous and foreign requests are rejected. Check cascades and retry the deleted session ID with old and new request IDs.
- In Progress, check mixed modes, equivalent loads, both sides, single dates, repeated dates, zero weight and custom calendar boundaries. Verify history and graphs follow the same period.

## Progress views and recovery tables

- Open Highlights, check recent versus lifetime records, then follow an exercise into each mode. Verify equivalent loads, sides, single observations, empty cards, duplicate dates and calendar links.
- Check dashboard Check in, Body Weight filters, separate rolling averages and expandable history. Check missing and zero values, notes and aligned set columns in cloud previews at 320px and 375px.
