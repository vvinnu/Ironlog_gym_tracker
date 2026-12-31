# IronLog architecture

## 01. Application overview

React 18, JSX and Vite serve a static frontend at /Ironlog_gym_tracker/. GitHub Actions deploys main to Pages. src/main.jsx mounts App in StrictMode, loads styles.css and registers public/sw.js in production. The worker uses its registration scope, waits for existing tabs to close on update, caches the base page, manifest and install icons and tries the network first for same-base GET requests. This does not guarantee offline logging.

## 02. Source map

- src/App.jsx coordinates account state, navigation, data loading, active sessions, saves and rotation retries. src/supabase.js supplies the shared client.
- src/features/auth/useAuth.js subscribes to auth events and restores the session. AuthPage and ResetPasswordPage handle signed-out and recovery flows.
- Dashboard, WorkoutsPage, HistoryPage, ProgressPage and SettingsPage are lazy-loaded from src/features/. Dashboard and Progress load the Recharts WeightChart separately.
- src/components/AppShared.jsx exports Stat, Empty and WorkoutRow. WorkoutLogger.jsx and its CSS own exercise cards, set editing, previous sets, custom creation and save controls. ProgressPage hosts BodyWeightCheckIn. Dashboard shows the latest morning measurement.

## 03. Services and utilities

Under src/services/, authService handles credentials and reset actions, exerciseService loads and creates exercises, bodyweightService reads and saves check-ins, and workoutService loads history and drafts and calls ironlog_save_session. App also rechecks a cloud draft directly before recovery. workoutPlanService manages plans and exercises. workoutRotationService manages rotation creation, reads and conditional advancement.

Under src/utils/, workoutHistory flattens nested sets. workoutCalculations selects previous performance by exercise ID, sorts by workout date then completion or creation time and calculates volume and peak loads. PRs group by exercise ID and side. Missing IDs fall back to the logged card ID, then the individual row. Display the name snapshot from the winning set. exerciseWeights converts kg/lbs and formatters handles numeric display. workoutDates owns local start and recovery rules. trackingModes is isolated preparation for a proposed integration.

## 04. Data flows

1. After sign-in, App fetches completed sessions, exercise library and body weight. Separate effects load drafts, plans and rotation.
2. Manual and plan starts capture one instant as started_at and a local workout_date. Dashboard reopens active metadata. A plan supplies ordered exercise cards and target counts. Suggested sessions retain a local rotation association.
3. Metadata and cards use ironlog-active-workout:<userId> and ironlog-workout-draft:<userId>. A valid stored day wins over a timestamp. When only a start timestamp survives, an explicit offset supplies the date and UTC uses the device zone. A matching owned cloud draft may supply a missing day without replacing local cards. Otherwise an empty date picker requires explicit confirmation. Cancel preserves entries. Valid dates remain locked. Cloud created_at can mean first save and is unsafe as a start fallback.
4. Saving an exercise sends the full draft. Completing uses the same RPC with p_complete enabled. The existing RPC locks owned drafts, replaces their cards and sets in one transaction and records completed_at separately. The client refreshes history and attempts conditional rotation advancement for matching suggestions. A pending rotation can be retried separately.
5. Cloud resume checks status and updated_at, confirms replacement of local data, rejects unsupported duration/distance entries and rebuilds ordered cards. Only a matching account and cloud ID can carry over local start and rotation metadata.
6. History displays workout_date. Dashboard counts the last seven local calendar days on render. Volume uses normalized kilograms times reps. Body weight uses morning and bedtime check-ins by measurement date.

## 05. Repository schema

The nine tables are exercises, workout_plans, workout_plan_exercises, workout_rotations, workout_rotation_steps, workouts, workout_exercises, workout_sets and bodyweight_logs. The repository defines RLS, ownership checks, historical exercise names, generated weight_kg and completed-session guards. No live schema comparison has been performed. See the [migration workflow](../supabase/migrations/README.md).

## 06. Implementation status

Plans, rotation, account-scoped local recovery, cloud resume, history and lazy loading are implemented. See [QA](QA.md) for verification coverage. Unilateral calculations and conversion tests exist. The active logger saves all three tracking modes through v2. Readers select nested rows compatible with both schemas. History and previous sets display side readings, while incompatible copy and resume paths are blocked. The private worker, receipt checks and role grants are described in the migration guide.

## 07. Limitations and planned work

SESSION_V2 in sessionV2.js gates the integrated editor and versioned transport. It is enabled for production. WorkoutLogger collects complete snapshots. App owns metadata, removal IDs and preferences. sessionRecovery.js validates local storage and reconciles acknowledgements with workoutService reads. The v1 RPC lacks a stable insert ID, exact start and rotation linkage. A local warning guards uncertain first inserts. See [tracking](UNILATERAL.md) and the [upgrade procedure](../supabase/verification/README.md#5-production-upgrade-procedure).

### Cloud drafts and exercise progress

workoutService.js lists draft counts and reads full sets on demand. App coordinates deletion with saves. cloudDrafts.js checks revisions and scopes local cleanup to the acknowledged account and session. Deployment requires the proposed delete RPC. ExerciseProgress derives mode-specific series from completed history via exerciseProgress.js, with inclusive calendar ranges and per-date maxima. RecordedSets is shared with cloud previews. ProgressPage opens Highlights by default. The dashboard check-in shortcut opens Body Weight. progressInsights.js compares valid sessions by mode, side and resistance. TrendChart uses calendar-day spacing and ProgressControls owns the shared date controls and training calendar.

## 08. Maintenance

Follow [coding standards](CODING_STANDARDS.md). Update this map and affected QA cases when ownership or payload shapes change. Never run the master schema as an upgrade.
