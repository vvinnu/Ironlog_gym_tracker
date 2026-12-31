import React, { lazy, Suspense, useEffect, useMemo, useState,useRef } from "react";
import { supabase, isCloudConfigured } from "./supabase";
import useAuth from "./features/auth/useAuth";
import AuthPage from "./features/auth/AuthPage";
import ResetPasswordPage from "./features/auth/ResetPasswordPage";
import { signOutAccount } from "./services/authService";
import { DEFAULT_EXERCISE_UNIT, convertWeight } from "./utils/exerciseWeights";
import { validCheckIn } from "./utils/weightTrends";
import { KG_PER_LB } from "./utils/exerciseWeights";
import { SESSION_V2, pendingKey } from "./utils/sessionV2.js";
import { restoreTrackingCard } from "./utils/trackingModes.js";
import { persistVersioned } from "./services/sessionRecovery.js";
import { loadDraft, matchesDraft, removeDraft } from "./utils/cloudDrafts.js";
import { readSession, deleteDraft, fetchTrackingPreferences } from "./services/workoutService.js";
import { startWorkout, originalDate, recentWorkoutCount, usesLegacyRotation, recoverCloudWorkout, recoverMissingDate } from "./utils/workoutDates";
import { getPreviousPerformance, workoutVolume, personalRecords } from "./utils/workoutCalculations";
import { normalizeWorkoutHistory } from "./utils/workoutHistory";
import { fetchBodyweightHistory, saveBodyweightEntry } from "./services/bodyweightService";
import { fetchCompletedWorkouts,fetchDraftWorkouts, saveWorkoutSession } from "./services/workoutService";
import { fetchExercises, createExerciseRecord } from "./services/exerciseService";
import { fetchWorkoutPlans,createWorkoutPlan,updateWorkoutPlan,deleteWorkoutPlan,} from "./services/workoutPlanService";
import {
  fetchActiveRotation,
  createWorkoutRotation,
  advanceWorkoutRotation,
} from "./services/workoutRotationService";

import { Home, Dumbbell, CalendarDays, TrendingUp, Settings, Menu, X, LogOut, CircleUserRound } from "lucide-react";
// ============================================================
// 01. LAZY-LOADED FEATURE PAGES
// ============================================================

const Dashboard = lazy(() => import("./features/dashboard/Dashboard"));
const WorkoutsPage = lazy(() => import("./features/workouts/WorkoutsPage"));
const HistoryPage = lazy(() => import("./features/history/HistoryPage"));
const ProgressPage = lazy(() => import("./features/progress/ProgressPage"));
const SettingsPage = lazy(() => import("./features/settings/SettingsPage"));
export default function App(){
  const [checkInShortcut,setCheckInShortcut] = useState(false);
  const [tab,setTab] = useState("Overview");
  useEffect(() => { if (tab !== "Progress") setCheckInShortcut(false); }, [tab]);
  // 02.14 - Keep authentication state in the dedicated hook.
  const {
    user, authLoading, recoveryMode, recoveryReady,
    recoveryError, finishRecovery, cancelRecovery,
  } = useAuth();
  // 02.14.01 - Busy is also used by workout/exercise operations.
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [workouts,setWorkouts] = useState([]);
  const [weights,setWeights] = useState([]);
  
  const [exerciseList,setExerciseList] = useState([]);

  // 02.07 - Saved workout plans for the current account.
  const [workoutPlans, setWorkoutPlans] = useState([]);
  const [workoutPlansLoading, setWorkoutPlansLoading] = useState(false);
  const [workoutPlansBusy, setWorkoutPlansBusy] = useState(false);

  // 02.09 - Active workout rotation for this account.
  const [workoutRotation, setWorkoutRotation] = useState(null);
  const [rotationLoading, setRotationLoading] = useState(false);
  const [rotationBusy, setRotationBusy] = useState(false);

  // 02.10 - Rotation updates awaiting confirmation after a
  // successfully completed workout.
  const [pendingRotationUpdate, setPendingRotationUpdate] =
    useState(null);
  const [rotationRetryBusy, setRotationRetryBusy] =
    useState(false);
  const rotationRetryLock = useRef(false);

  const [newExerciseName,setNewExerciseName] = useState("");

  const [newExerciseMuscle,setNewExerciseMuscle] = useState("");
  const [showExerciseForm,setShowExerciseForm] = useState(false);
  const [activeWorkout,setActiveWorkout] = useState(null);
  // 02.04 - Unfinished sessions available in Supabase.
const [preferences, setPreferences] = useState(null);
const [deletingDraft, setDeletingDraft] = useState(false);
const [versionBusy, setVersionBusy] = useState(false);
const [pending, setPending] = useState(false);
const [refreshVersion, setRefreshVersion] = useState(0);

useEffect(() => {
  if (!SESSION_V2 || !user?.id) return;
  let alive = true;
  fetchTrackingPreferences(user.id).then(({data, error}) => {
    if (!alive) return;
    if (error) setNotice("Preferences unavailable. Check tracking mode and unit before saving.");
    setPreferences({owner:user.id, values:Object.fromEntries((data || []).map(p => [p.exercise_id,p]))});
  });
  return () => { alive = false; };
}, [user?.id, refreshVersion]);

const defaults = preferences?.owner === user?.id ? preferences?.values : null;
const [cloudDrafts, setCloudDrafts] = useState([]);
const [cloudDraftsLoading, setCloudDraftsLoading] = useState(false);
  // ============================================================
// 02. LOCAL WORKOUT METADATA RECOVERY
// ============================================================

// 02.01 - Track which account's draft has been loaded.
const restoredDraftUser = useRef(null);

// 02.02 - Restore workout metadata when the account changes.
useEffect(() => {
  if (!user?.id) {
    restoredDraftUser.current = null;
    setPreferences(null);
    setPending(false);
    setActiveWorkout(null);
    return;
  }

  const key = `ironlog-active-workout:${user.id}`;
  let restored = null;

  try {
    const saved = localStorage.getItem(key);

    if (!saved) {
      // Legacy cards alone have no reliable start date. Keep them available
      // for inspection without assigning the next workout's date.
      const cards = JSON.parse(localStorage.getItem(`ironlog-workout-draft:${user.id}`) || "[]");
      if (Array.isArray(cards) && cards.length) {
        restored = {
          id: crypto.randomUUID(), owner_user_id: user.id,
          name: "Recovered workout", workout_date: "", notes: "", sets: [],
        };
      }
    } else {
      const parsed = JSON.parse(saved);

      if (
        parsed &&
        typeof parsed === "object" &&
        typeof parsed.name === "string" &&
        (!parsed.owner_user_id ||
          parsed.owner_user_id === user.id)
      ) {
        // 02.02.01 - Upgrade older account-specific drafts.
        restored = {
          ...parsed,
          id: parsed.id || parsed.cloud_id || crypto.randomUUID(),
          workout_date: originalDate(parsed),
          owner_user_id: user.id,
        };
      }
    }
  } catch {
    setNotice("Unable to restore the saved workout metadata.");
  }

  restoredDraftUser.current = user.id;
  setActiveWorkout(restored);
  try {
    setPending(!!restored && !!localStorage.getItem(pendingKey(user.id, restored.cloud_id || restored.id)));
  } catch {
    setPending(SESSION_V2);
    setNotice("Local storage is unavailable. Check browser storage before saving.");
  }
}, [user?.id]);

// 02.03 - Persist metadata only for the correct account.
useEffect(() => {
  if (!user?.id || restoredDraftUser.current !== user.id) {
    return;
  }

  // 02.03.01 - Never persist metadata from another account.
  if (!activeWorkout || activeWorkout.owner_user_id !== user.id) {
    return;
  }

  try {
    localStorage.setItem(
      `ironlog-active-workout:${user.id}`,
      JSON.stringify(activeWorkout)
    );
  } catch {
    setNotice("Unable to save workout metadata locally.");
  }
}, [activeWorkout, user?.id]);

// ============================================================
// 02.10 - RESTORE PENDING ROTATION UPDATE
// ============================================================

/**
 * 02.10 - Restore the retry information for the signed-in user.
 *
 * A completed workout is never saved again by this recovery.
 * The retry record contains only rotation identifiers.
 */
useEffect(() => {
  setPendingRotationUpdate(null);

  if (!user?.id) return;

  try {
    const saved = localStorage.getItem(
      `ironlog-pending-rotation:${user.id}`
    );

    if (!saved) return;

    const parsed = JSON.parse(saved);

    if (
      usesLegacyRotation(parsed) && parsed?.userId === user.id &&
      typeof parsed.rotationId === "string" &&
      typeof parsed.stepId === "string" &&
      Number.isInteger(parsed.position)
    ) {
      setPendingRotationUpdate(parsed);
    }
  } catch {
    setNotice(
      "Unable to restore the pending rotation update."
    );
  }
}, [user?.id]);

// ============================================================
// 02.05 - LOAD UNFINISHED CLOUD WORKOUTS
// ============================================================

/**
 * 02.05 - Discover unfinished workouts saved to Supabase.
 * Restore a missing date only from a matching owned draft.
 */
useEffect(() => {
  if (!user?.id || !supabase) {
    setCloudDrafts([]);
    setCloudDraftsLoading(false);
    return;
  }

  let cancelled = false;

  async function loadCloudDrafts() {
    setCloudDrafts([]);
    setCloudDraftsLoading(true);

    try {
      const { data, error } = await fetchDraftWorkouts();

      if (cancelled) return;

      if (error) {
        setNotice(`Unable to load cloud drafts: ${error.message}`);
        return;
      }

      setCloudDrafts(data || []);
      setActiveWorkout(draft => recoverMissingDate(draft, data || [], user.id));
    } catch (error) {
      if (!cancelled) {
        setNotice(`Unable to load cloud drafts: ${error.message}`);
      }
    } finally {
      if (!cancelled) {
        setCloudDraftsLoading(false);
      }
    }
  }

  loadCloudDrafts();

  return () => {
    cancelled = true;
  };
}, [user?.id]);

  // 02.11 - Body-weight display preference.
  const [weightUnit, setWeightUnit] = useState(() => {
    try {
      return localStorage.getItem("ironlog-weight-unit") === "lbs"
        ? "lbs"
        : "kg";
    } catch {
      return "kg";
    }
  });

  // 02.12 - Prevent duplicate check-in submissions.
  const [weightSaving, setWeightSaving] = useState(false);

  // 02.13 - Persist the preferred display unit.
  useEffect(() => {
    try {
      localStorage.setItem("ironlog-weight-unit", weightUnit);
    } catch {
      // The app can continue without local preferences.
    }
  }, [weightUnit]);
  const [muscleFilter,setMuscleFilter] = useState("All");
  const [mobileMenu,setMobileMenu] = useState(false);

  // 02.15 - Session and recovery events are handled in useAuth.js.

  useEffect(()=>{
    if(!user || !supabase) return;
    let alive=true;
    const initialWeights = new Set(weights);
    (async()=>{

// ============================================================
// 02.01 - LOAD USER DATA FROM SUPABASE
// ============================================================
//
// Load completed workouts, bodyweight history,
// and the exercise library through their dedicated services.

const [w, b, e] = await Promise.all([
  fetchCompletedWorkouts(),

// 02.02 - Retrieve bodyweight history.
// See: src/services/bodyweightService.js
fetchBodyweightHistory(),

  // 02.03 - Exercise library query; see exerciseService.js.
  fetchExercises(),

]);      if(!alive) return;
 if (w.error) {
  setNotice(w.error.message);
} else {

// 02.01 - Normalize the completed workouts loaded from Supabase.
setWorkouts(normalizeWorkoutHistory(w.data));

}
      if (b.error) setNotice(b.error.message);
      else setWeights(current => {
        // A check-in may have finished while the initial history request was in flight.
        const saved = current.filter(row => row.user_id === user.id && !initialWeights.has(row));
        return [...saved,...(b.data || []).filter(row => !saved.some(item => item.id === row.id))];
      });
if (e.error) {
  setNotice(e.error.message);
} else {
  setExerciseList(e.data || []);
}
    })();
    return ()=>{alive=false};
  },[user]);

// ============================================================
// 02.06 - RESTORE A CLOUD WORKOUT DRAFT
// ============================================================

/** Serialize deletion with versioned saves without unmounting the editor. */
async function deleteCloudDraft(draft) {
  if (savingSession.current || restoredDraftUser.current !== user.id) return;
  savingSession.current = true;
  try {
    const deleted = await removeDraft(draft, user.id, message => window.confirm(message), item => {
      setDeletingDraft(true);
      return deleteDraft(item);
    }, localStorage);
    if (!deleted || restoredDraftUser.current !== user.id) return;
    setActiveWorkout(current => matchesDraft(current, user.id, draft.id) ? null : current);
    setCloudDrafts(items => items.filter(item => item.id !== draft.id));
    const {data, error} = await fetchDraftWorkouts();
    if (restoredDraftUser.current !== user.id) return;
    if (!error) setCloudDrafts(data);
    setNotice(!deleted.cleared ? "Cloud draft deleted. Local cleanup failed. Review local entries before retrying." :
      error ? "Draft deleted. Refresh to reload other drafts." : "Draft deleted.");
  } catch (error) {
    if (restoredDraftUser.current === user.id) setNotice(error.message);
  } finally {
    savingSession.current = false;
    setDeletingDraft(false);
  }
}

/** Reload the complete card graph before replacing any local data. */
async function resumeCloudDraft(draft) {
  if (!user?.id || !draft?.id || !supabase) return;

  try {
    draft = await loadDraft(draft, user.id, readSession);
    if (restoredDraftUser.current !== user.id || savingSession.current) return;
  } catch (error) {
    if (restoredDraftUser.current === user.id) setNotice(error.message);
    return;
  }
  if (!SESSION_V2 && (draft.last_request_id || draft.workout_exercises?.some(card =>
    card.tracking_mode && card.tracking_mode !== "standard"))) {
    setNotice("This cloud draft requires the updated editor. Your local workout is unchanged.");
    return;
  }

  // 02.06.01 - Check for existing local workout data.
  const metadataKey = `ironlog-active-workout:${user.id}`;
  const cardsKey = `ironlog-workout-draft:${user.id}`;

  let existingCards = [];

  try {
    const storedCards = localStorage.getItem(cardsKey);
    const parsedCards = storedCards
      ? JSON.parse(storedCards)
      : [];

    existingCards = Array.isArray(parsedCards)
      ? parsedCards
      : [];
  } catch {
    setNotice("Unable to inspect the local workout draft.");
    return;
  }

  const hasLocalWorkout = Boolean(activeWorkout) ||
    existingCards.length > 0;

  if (hasLocalWorkout) {
    const confirmed = window.confirm(
      "Resume this cloud workout? " +
      "Your current local workout and its exercise entries " +
      "will be replaced. Unsaved local changes will be lost."
    );

    if (!confirmed) return;
  }

  // 02.06.02 - Reject measurements the logger cannot edit.
  const hasUnsupportedSets = (draft.workout_exercises || [])
    .some(exercise =>
      (exercise.workout_sets || []).some(set =>
        set.duration_seconds != null ||
        set.distance_km != null
      )
    );

  if (!SESSION_V2 && hasUnsupportedSets) {
    setNotice(
      "This cloud workout contains duration or distance data " +
      "that the current logger cannot safely restore."
    );
    return;
  }

  // 02.06.03 - Convert cloud exercises into logger cards.
  const recoveredCards = [...(draft.workout_exercises || [])]
    .sort((a, b) => a.position - b.position)
    .map(exercise => SESSION_V2 ? {...restoreTrackingCard(exercise), saved:true} : ({
      id: crypto.randomUUID(),
      exercise_id: exercise.exercise_id,
      name: exercise.exercise_name,
      weight_unit: exercise.weight_unit || "kg",
      rows: [...(exercise.workout_sets || [])]
        .sort((a, b) => a.set_number - b.set_number)
        .map(set => ({
          id: crypto.randomUUID(),
          weight: set.weight_kg == null
            ? ""
            : convertWeight(set.weight ?? set.weight_kg, set.weight_unit || "kg", exercise.weight_unit || "kg"),
          reps: set.reps == null
            ? ""
            : String(set.reps),
        })),
      collapsed: false,
      previousCollapsed: false,
      saved: true,
    }));

  // 02.06.03 - Preserve the cloud ID for subsequent saves.
  const recoveredWorkout = recoverCloudWorkout(draft, activeWorkout, user.id);

  // 02.06.04 - Persist recovery with rollback on storage failure.
  let previousCards;
  let previousMetadata;

  try {
    previousCards = localStorage.getItem(cardsKey);
    previousMetadata = localStorage.getItem(metadataKey);

    localStorage.setItem(
      cardsKey,
      JSON.stringify(recoveredCards)
    );

    localStorage.setItem(
      metadataKey,
      JSON.stringify(recoveredWorkout)
    );
  } catch {
    try {
      if (previousCards === null) {
        localStorage.removeItem(cardsKey);
      } else if (previousCards !== undefined) {
        localStorage.setItem(cardsKey, previousCards);
      }

      if (previousMetadata === null) {
        localStorage.removeItem(metadataKey);
      } else if (previousMetadata !== undefined) {
        localStorage.setItem(metadataKey, previousMetadata);
      }
    } catch {
      setNotice("Recovery failed and local draft rollback was unsuccessful.");
      return;
    }

    setNotice("Unable to store the recovered cloud workout locally.");
    return;
  }

  setActiveWorkout(recoveredWorkout);
  setNotice(`Cloud workout "${draft.name}" restored.`);
}

  const { totalVolume, prs } = useMemo(() => {
    const sets = workouts.flatMap(workout => workout.sets || []);
    return { totalVolume: workoutVolume(sets), prs: personalRecords(sets) };
  }, [workouts]);
  // 02.14 - Prefer the latest morning measurement for
  // the Dashboard's body-weight summary.
  const latestMorningWeight = [...weights]
    .filter(entry => validCheckIn(entry) && entry.check_in_type === "morning")
    .sort((a, b) =>
      b.measurement_date.localeCompare(a.measurement_date)
    )[0];

  const latestWeight = latestMorningWeight
    ? Number(latestMorningWeight.weight_kg)
    : null;
  const weekCount = recentWorkoutCount(workouts);

/**
 * Previous completed performance for each exercise.
 * Recalculates only when the workout history changes.
 */
const previousPerformance = useMemo(
  () => getPreviousPerformance(workouts),
  [workouts]
);
  // 03.00 - Authentication forms and actions live in features/auth/.
// 03.01 - Sign out without deleting locally saved workout drafts.
async function signOut() {
  const { error } = await signOutAccount();

  if (error) {
    setNotice(error.message);
    return;
  }

  // 03.01.01 - The auth hook clears the user on SIGNED_OUT.
  setWorkouts([]);
  setWeights([]);
  setExerciseList([]);
  setActiveWorkout(null);
  setShowExerciseForm(false);
}
  
  // ============================================================
  // 02.08 - LOAD SAVED WORKOUT PLANS
  // ============================================================

  /**
   * 02.08 - Load plans whenever the signed-in account changes.
   * RLS restricts records to the current account.
   */
  useEffect(() => {
    if (!user?.id || !supabase) {
      setWorkoutPlans([]);
      setWorkoutPlansLoading(false);
      return;
    }

    let cancelled = false;

    setWorkoutPlans([]);
    setWorkoutPlansLoading(true);

    async function loadPlans() {
      try {
        const { data, error } = await fetchWorkoutPlans();

        if (cancelled) return;

        if (error) {
          setNotice(`Unable to load workout plans: ${error.message}`);
        } else {
          setWorkoutPlans(data || []);
        }
      } catch (error) {
        if (!cancelled) {
          setNotice(`Unable to load workout plans: ${error.message}`);
        }
      } finally {
        if (!cancelled) {
          setWorkoutPlansLoading(false);
        }
      }
    }

    loadPlans();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // ============================================================
  // 03.04 - WORKOUT PLAN VALIDATION
  // ============================================================

  /**
   * 03.04 - Validate plan details before saving to Supabase.
   * @param {Object} form - Editable workout plan.
   * @returns {Object} Normalized plan payload.
   */
  function validateWorkoutPlan(form) {
    const name = form.name.trim();

    if (!name || name.length > 120) {
      throw new Error(
        "Plan name must be between 1 and 120 characters."
      );
    }

    if (!form.exercises.length) {
      throw new Error("Add at least one exercise to the plan.");
    }

    const seen = new Set();

    const exercises = form.exercises.map(entry => {
      if (seen.has(entry.exercise_id)) {
        throw new Error("A plan cannot contain duplicate exercises.");
      }

      seen.add(entry.exercise_id);

      if (!exerciseList.some(item =>
        item.id === entry.exercise_id
      )) {
        throw new Error(
          "One of the selected exercises is no longer available."
        );
      }

      const rawSets = String(entry.target_sets ?? "").trim();
      const targetSets = rawSets === ""
        ? null
        : Number(rawSets);

      if (
        targetSets !== null &&
        (!Number.isSafeInteger(targetSets) || targetSets <= 0)
      ) {
        throw new Error(
          "Target sets must be a positive whole number."
        );
      }

      const targetReps =
        String(entry.target_reps ?? "").trim() || null;

      return {
        exercise_id: entry.exercise_id,
        target_sets: targetSets,
        target_reps: targetReps,
      };
    });

    return {
      name,
      notes: form.notes.trim(),
      exercises,
    };
  }

  // ============================================================
  // 03.05 - SAVE WORKOUT PLAN
  // ============================================================

  /**
   * 03.05 - Create or update a saved workout plan.
   * @param {string|null} planId - Existing ID or null.
   * @param {Object} form - Plan editor values.
   */
  async function savePlan(planId, form) {
    if (!user?.id || !supabase) {
      throw new Error("Sign in to save workout plans.");
    }

    if (workoutPlansBusy) return;

    const validated = validateWorkoutPlan(form);

    setWorkoutPlansBusy(true);

    try {
      const result = planId
        ? await updateWorkoutPlan(user.id, planId, validated)
        : await createWorkoutPlan(user.id, validated);

      if (result.error) {
        throw new Error(result.error.message);
      }

      const refreshed = await fetchWorkoutPlans();


      if (refreshed.error) {
        throw new Error(
          "Plan was saved to Supabase, but the list could not refresh. " +
          "Refresh the page before trying again. " +
          refreshed.error.message
        );
      }


      setWorkoutPlans(refreshed.data || []);
      setNotice(
        planId ? "Workout plan updated." : "Workout plan created."
      );
    } finally {
      setWorkoutPlansBusy(false);
    }
  }

  // ============================================================
  // 03.06 - DELETE WORKOUT PLAN
  // ============================================================

  /**
   * 03.06 - Delete a saved plan after UI confirmation.
   * @param {string} planId - Plan to delete.
   */
  async function removePlan(planId) {
    if (!user?.id || !supabase) {
      throw new Error("Sign in to delete workout plans.");
    }

    if (workoutPlansBusy) return;

    setWorkoutPlansBusy(true);

    try {
      const { error } = await deleteWorkoutPlan(planId);

      if (error) {
        throw new Error(error.message);
      }

      setWorkoutPlans(previous =>
        previous.filter(plan => plan.id !== planId)
      );

      setNotice("Workout plan deleted.");
    } finally {
      setWorkoutPlansBusy(false);
    }
  }

  
  // ============================================================
  // 02.09 - LOAD ACTIVE WORKOUT ROTATION
  // ============================================================

  useEffect(() => {
    if (!user?.id || !supabase) {
      setWorkoutRotation(null);
      setRotationLoading(false);
      return;
    }

    let cancelled = false;
    setWorkoutRotation(null);
    setRotationLoading(true);

    async function loadRotation() {
      const { data, error } = await fetchActiveRotation();

      if (cancelled) return;

      if (error) {
        setNotice(`Unable to load rotation: ${error.message}`);
      } else {
        setWorkoutRotation(data);
      }

      setRotationLoading(false);
    }

    loadRotation();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // ============================================================
  // 03.08 - CREATE WORKOUT ROTATION
  // ============================================================

  /**
   * 03.08 - Create and activate a workout rotation.
   */
  async function saveRotation(name, steps) {
    if (!user?.id) {
      throw new Error("Sign in first.");
    }

    if (rotationBusy) {
      throw new Error("A rotation operation is in progress.");
    }

    if (
      !name.trim() ||
      name.trim().length > 120 ||
      steps.length === 0
    ) {
      throw new Error("Enter a valid rotation.");
    }

    for (const step of steps) {
      if (
        step.kind !== "rest" &&
        (
          step.kind !== "workout" ||
          !workoutPlans.some(p => p.id === step.plan_id)
        )
      ) {
        throw new Error("Select a valid saved plan for each workout step.");
      }
    }

    setRotationBusy(true);

    try {
      const result = await createWorkoutRotation(
        user.id,
        name.trim(),
        steps
      );

      if (result.error) throw new Error(result.error.message);

      const refreshed = await fetchActiveRotation();

      if (refreshed.error) {
        throw new Error(refreshed.error.message);
      }

      setWorkoutRotation(refreshed.data);
      setNotice("Workout rotation activated.");
    } finally {
      setRotationBusy(false);
    }
  }

  // ============================================================
  // 03.09 - ADVANCE WORKOUT ROTATION
  // ============================================================

  /**
   * 03.09 - Advance the current step after a rest day or skip.
   */
  async function advanceRotation() {
    if (!workoutRotation) {
      throw new Error("No active rotation.");
    }

    if (rotationBusy) {
      throw new Error("A rotation operation is in progress.");
    }

    setRotationBusy(true);

    try {
      const result = await advanceWorkoutRotation(workoutRotation);

      if (result.error) throw new Error(result.error.message);

      const refreshed = await fetchActiveRotation();

      if (refreshed.error) {
        throw new Error(refreshed.error.message);
      }

      setWorkoutRotation(refreshed.data);
      setNotice("Rotation advanced to the next step.");
    } finally {
      setRotationBusy(false);
    }
  }

  // ============================================================
  // 03.07 - START WORKOUT FROM A SAVED PLAN
  // ============================================================


  /**
   * 03.07 - Convert a saved plan into a new local workout.
   * Uses the existing logger draft format and storage keys.
   * Does not modify the saved plan or cloud workout drafts.
   *
   * @param {Object} selectedPlan - Plan selected by the user.
   * @returns {boolean} Whether the workout was started.
   */
  function startWorkoutFromPlan(selectedPlan, rotationStepId = null) {
    if (!user?.id || !selectedPlan?.id) {
      setNotice("Sign in and select a workout plan first.");
      return false;
    }

    // 03.07.01 - Use the current plan from application state.
    const plan = workoutPlans.find(
      item => item.id === selectedPlan.id
    );

    if (!plan) {
      setNotice("This plan is no longer available. Refresh the page.");
      return false;
    }

    const entries = [
      ...(plan.workout_plan_exercises || []),
    ].sort((a, b) => a.position - b.position);

    if (!entries.length) {
      setNotice("Add exercises to this plan before starting it.");
      return false;
    }

    // 03.07.02 - Validate every exercise before changing local data.
    const plannedExercises = [];

    for (const entry of entries) {
      const exercise = exerciseList.find(
        item => item.id === entry.exercise_id
      );

      if (!exercise) {
        setNotice(
          "An exercise in this plan is unavailable. " +
          "Refresh the exercise library before starting."
        );
        return false;
      }

      const setCount = entry.target_sets == null
        ? 3
        : Number(entry.target_sets);

      if (
        !Number.isSafeInteger(setCount) ||
        setCount < 1 ||
        setCount > 100
      ) {
        setNotice(
          "This plan has an invalid target set count. " +
          "Use a value between 1 and 100."
        );
        return false;
      }

      plannedExercises.push({
        exercise,
        setCount,
        targetReps: entry.target_reps || "",
      });
    }

    // 03.07.03 - Inspect the current account's local draft.
    const metadataKey = `ironlog-active-workout:${user.id}`;
    const cardsKey = `ironlog-workout-draft:${user.id}`;

    let previousMetadata;
    let previousCards;
    let existingCards;

    try {
      previousMetadata = localStorage.getItem(metadataKey);
      previousCards = localStorage.getItem(cardsKey);

      existingCards = previousCards
        ? JSON.parse(previousCards)
        : [];

      if (!Array.isArray(existingCards)) {
        throw new Error("Invalid existing workout draft.");
      }
    } catch {
      setNotice(
        "Unable to inspect the current local workout. " +
        "No changes were made."
      );
      return false;
    }

    // 03.07.04 - Never silently replace unfinished local work.
    const hasLocalWorkout =
      Boolean(activeWorkout) ||
      Boolean(previousMetadata) ||
      existingCards.length > 0;

    if (hasLocalWorkout) {
      const confirmed = window.confirm(
        `Start "${plan.name}"? ` +
        "Your current local workout and its entered sets " +
        "will be replaced. Unsaved local changes will be lost. " +
        "Workouts already saved to Supabase will remain in the cloud."
      );

      if (!confirmed) return false;
    }

    // 03.07.05 - Build ordered cards for the existing logger.
    const newCards = plannedExercises.map(
      ({ exercise, setCount, targetReps }) => ({
        id: crypto.randomUUID(),
        exercise_id: exercise.id,
        name: exercise.name,
        tracking_mode: SESSION_V2 ? defaults?.[exercise.id]?.tracking_mode || previousPerformance[exercise.id]?.tracking_mode || "standard" : "standard",
        weight_unit: defaults?.[exercise.id]?.weight_unit || previousPerformance[exercise.id]?.weight_unit || DEFAULT_EXERCISE_UNIT,
        target_sets: setCount,
        target_reps: targetReps,
        rows: Array.from({ length: setCount }, () => ({
          id: crypto.randomUUID(),
          weight: "",
          reps: "",
        })),
        collapsed: false,
        previousCollapsed: false,
        saved: false,
      })
    );

    // 03.07.06 - Create independent workout metadata.
    // V2 transmits the plan snapshot. Legacy saves keep it locally.
    const newWorkout = {
      ...startWorkout(user.id),
      source_plan_id: plan.id,
      rotation_revision: rotationStepId ? workoutRotation?.rotation_revision : null,
      name: plan.name,
      notes: plan.notes || "",

      // 03.07.09 - Local rotation association.
      // Capture the original suggestion generation before any later refresh.
      rotation_id: rotationStepId ? workoutRotation?.id : null,
      rotation_step_id: rotationStepId,
      rotation_position: rotationStepId
        ? workoutRotation?.next_position
        : null,
    };

    // 03.07.07 - Save both local records with rollback on failure.
    try {
      localStorage.setItem(
        cardsKey,
        JSON.stringify(newCards)
      );

      localStorage.setItem(
        metadataKey,
        JSON.stringify(newWorkout)
      );
    } catch {
      try {
        if (previousCards === null) {
          localStorage.removeItem(cardsKey);
        } else {
          localStorage.setItem(cardsKey, previousCards);
        }

        if (previousMetadata === null) {
          localStorage.removeItem(metadataKey);
        } else {
          localStorage.setItem(metadataKey, previousMetadata);
        }
      } catch {
        setNotice(
          "Workout setup failed and local recovery was unsuccessful. " +
          "Avoid refreshing until you check your current workout."
        );
        return false;
      }

      setNotice("Unable to store the planned workout locally.");
      return false;
    }

    // 03.07.08 - A new workout ID remounts the logger.
    // Its cards are restored from the newly written local draft.
    setActiveWorkout(newWorkout);
    setNotice(`Workout "${plan.name}" started.`);
    return true;
  }

  /**
   * 03.10 - Start only the currently suggested rotation step.
   */
  function startSuggestedWorkout(plan) {
    const step = workoutRotation?.workout_rotation_steps?.find(
      item => item.position === workoutRotation.next_position
    );

    if (
      !step ||
      step.kind !== "workout" ||
      step.plan_id !== plan.id
    ) {
      setNotice("Suggested workout changed. Refresh the page.");
      return false;
    }

    return startWorkoutFromPlan(plan, step.id);
  }

  // 02.05 - Create from the active logger and update the shared library.
  async function createWorkoutExercise({ name, primary, secondary, equipment }) {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 120) throw new Error("Exercise name must be 1–120 characters.");
    if (exerciseList.some(e => e.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      throw new Error("An exercise with this name already exists.");
    }
    const { data, error } = await createExerciseRecord(
      user.id, trimmed, primary.trim(),
      [...new Set(secondary.split(",").map(s => s.trim()).filter(Boolean))], equipment.trim()
    );
    if (error) throw new Error(error.message);
    setExerciseList(prev => [...prev.filter(e => e.id !== data.id), data].sort((a,b) => a.name.localeCompare(b.name)));
    return data;
  }

  async function createExercise(){

    const name=newExerciseName.trim();
    if(!name){setNotice("Exercise name is required.");return;}
    if(exerciseList.some(e=>e.name.trim().toLowerCase()===name.toLowerCase())){
      setNotice("An exercise with this name already exists. Select it from the list.");return;
    }
    setBusy(true);
    // 02.04 - Persist exercise through exerciseService.js.
    const {data,error}=await createExerciseRecord(
      user.id, name, newExerciseMuscle.trim()
    );
    setBusy(false);
    if(error){setNotice(error.message);return;}
setExerciseList(prev =>
  [...prev, data].sort((a, b) => a.name.localeCompare(b.name))
);

setNewExerciseName("");
setNewExerciseMuscle("");
setShowExerciseForm(false);
setNotice("Exercise created.");
  }

  // ============================================================
  // 03.12 - COMPLETED WORKOUT ROTATION RECOVERY
  // ============================================================

  /**
   * 03.12.01 - Store a pending rotation update.
   *
   * This is called only after the workout has been saved.
   * The record is kept separately from workout draft data.
   *
   * @param {Object} target - Completed workout's rotation.
   */
  function rememberPendingRotation(target) {
    setPendingRotationUpdate(target);

    try {
      localStorage.setItem(
        `ironlog-pending-rotation:${target.userId}`,
        JSON.stringify(target)
      );
    } catch {
      setNotice(
        "Workout saved, but rotation retry information " +
        "could not be stored locally. Keep this page open."
      );
    }
  }

  /**
   * 03.12.02 - Clear a confirmed rotation update.
   *
   * @param {Object} target - Rotation update to clear.
   */
  function clearPendingRotation(target) {
    try {
      localStorage.removeItem(
        `ironlog-pending-rotation:${target.userId}`
      );
    } catch {
      // In-memory state is still cleared for this session.
    }

    setPendingRotationUpdate(null);
  }

  /**
   * 03.12.03 - Advance only the original completed step.
   *
   * The latest rotation is fetched before attempting the
   * update. A changed rotation is never advanced blindly.
   *
   * @param {Object} target - Saved rotation association.
   * @returns {Promise<void>}
   */
  async function applyCompletedRotation(target) {
    if (!usesLegacyRotation(target) || !user?.id || target.userId !== user.id) {
      throw new Error("The signed-in account has changed.");
    }

    const latest = await fetchActiveRotation();

    if (latest.error) {
      throw new Error(latest.error.message);
    }

    setWorkoutRotation(latest.data);

    const currentStep =
      latest.data?.workout_rotation_steps?.find(
        step => step.position === latest.data.next_position
      );

    if (
      latest.data?.id !== target.rotationId ||
      latest.data.next_position !== target.position ||
      (target.generation != null && target.generation !== latest.data.rotation_revision) ||
      currentStep?.id !== target.stepId
    ) {
      throw new Error(
        "The active rotation no longer matches the " +
        "completed workout. No step was advanced. " +
        "Review your rotation before trying again."
      );
    }

    const advanced = await advanceWorkoutRotation(latest.data);

    if (advanced.error) {
      throw new Error(advanced.error.message);
    }

    // The update succeeded. Confirm the new server state.
    const refreshed = await fetchActiveRotation();

    if (refreshed.error) {
      throw new Error(
        "The update may have succeeded, but the latest " +
        "rotation could not be loaded: " +
        refreshed.error.message
      );
    }

    setWorkoutRotation(refreshed.data);
    clearPendingRotation(target);
  }

  /**
   * 03.12.04 - Retry a rotation update without saving
   * the completed workout again.
   *
   * Uses a synchronous lock to prevent repeated clicks.
   */
  async function retryRotationUpdate() {
    if (
      !pendingRotationUpdate ||
      rotationRetryLock.current
    ) {
      return;
    }

    rotationRetryLock.current = true;
    setRotationRetryBusy(true);

    try {
      await applyCompletedRotation(pendingRotationUpdate);

      setNotice(
        "Rotation updated successfully. " +
        "Your workout was already saved."
      );
    } catch (error) {
      setNotice(
        "Workout is saved. Rotation update still needs " +
        "attention: " + error.message
      );
    } finally {
      rotationRetryLock.current = false;
      setRotationRetryBusy(false);
    }
  }

  // 03.01 - Remounting the logger must not start a second concurrent save.
  const savingSession = useRef(false);
  // 03.12 - Versioned saves never enter the legacy rotation queue.
  async function saveVersion(cards, complete, retry = false) {
    if (activeWorkout?.owner_user_id !== user.id || savingSession.current) throw new Error("Workout unavailable.");
    if (!retry && (localStorage.getItem("ironlog-workout-draft:" + user.id) !== JSON.stringify(cards) ||
        localStorage.getItem("ironlog-active-workout:" + user.id) !== JSON.stringify(activeWorkout))) {
      throw new Error("Your local changes are not stored. Check storage space and other tabs before saving.");
    }
    savingSession.current = true;
    setVersionBusy(true);
    const currentAccount = () => restoredDraftUser.current === user.id;
    try {
      const {merged, ack} = await persistVersioned(activeWorkout, cards, complete, retry, currentAccount);
      if (!currentAccount()) return;
      setPending(false);
      setPreferences(null);
      setRefreshVersion(n => n + 1);
      setActiveWorkout(merged?.workout || null);
      if (!merged) {
        setTab("History");
        setNotice(ack.rotation_result === "changed" ? "Saved. Rotation changed and was not advanced." :
          ack.rotation_result === "advanced" ? "Saved and rotation advanced." : "Workout saved.");
      } else {
        setNotice("Draft saved.");
      }
      const [drafts, history, rotation] = await Promise.all([
        fetchDraftWorkouts(), merged ? null : fetchCompletedWorkouts(),
        ack.rotation_result ? fetchActiveRotation() : null,
      ]);
      if (currentAccount()) {
        if (drafts.data) setCloudDrafts(drafts.data);
        if (history?.data) setWorkouts(normalizeWorkoutHistory(history.data));
        if (rotation && !rotation.error) setWorkoutRotation(rotation.data);
        if (drafts.error || history?.error || rotation?.error) setNotice("Saved. Refresh to reload cloud data.");
      }
    } catch (error) {
      if (currentAccount()) {
        const stored = JSON.parse(localStorage.getItem("ironlog-active-workout:" + user.id) || "null");
        if (stored?.id === activeWorkout.id && stored.owner_user_id === user.id) setActiveWorkout({...stored, editor_id:crypto.randomUUID()});
        setPending(!!localStorage.getItem(pendingKey(user.id, activeWorkout.cloud_id || activeWorkout.id)));
        setNotice(error.message);
      }
    } finally {
      savingSession.current = false;
      setVersionBusy(false);
    }
  }

  async function saveSession(exercises, complete = false) {
    if (SESSION_V2) return saveVersion(exercises, complete);
    if (savingSession.current) throw new Error("A workout save is already in progress.");
    savingSession.current = true;
    try {
      return await persistSession(exercises, complete);
    } finally {
      savingSession.current = false;
    }
  }

  async function persistSession(exercises, complete) {
    if (!supabase || !user || activeWorkout?.owner_user_id !== user.id) {
      throw new Error("Sign in and start a workout first.");
    }

    // v1 has no idempotency token. Require review before repeating an uncertain insert.
    if (!originalDate(activeWorkout)) throw new Error("Confirm the original workout date before saving.");
    const key = "ironlog-unconfirmed-v1:" + user.id + ":" + activeWorkout.id;
    const inserting = !activeWorkout.cloud_id;
    if (inserting) {
      if (localStorage.getItem(key) && !window.confirm(
        "A previous save may have succeeded. Check cloud drafts and history first. Create another workout anyway?"
      )) throw new Error("Local workout retained.");
      localStorage.setItem(key, "pending");
    }
    const { data, error } = await saveWorkoutSession(activeWorkout, exercises, complete);
    if (restoredDraftUser.current !== user.id) throw new Error("Account changed during save.");
    if (error) throw new Error(error.message);
    if (inserting) localStorage.removeItem(key);

    if (!complete) {
      setActiveWorkout(previous =>
        previous?.id === activeWorkout.id && previous.owner_user_id === user.id
          ? { ...previous, cloud_id: data }
          : previous
      );

      // 03.01.01 - Refresh cloud drafts after saving.
      const { data: drafts, error: draftsError } =
        await fetchDraftWorkouts();

      if (draftsError) {
        setNotice(
          `Workout saved, but cloud drafts could not refresh: ${draftsError.message}`
        );
      } else {
        setCloudDrafts(drafts || []);
      }

      return data;
    }

// 03.02 - Refresh completed history after saving a workout.
// Uses the same query as the initial data load.
const { data: completed, error: historyError } =
  await fetchCompletedWorkouts();
    if (historyError) {
      setNotice(
        "Workout saved, but history could not refresh: " +
        historyError.message
      );
    } else {

// 02.02 - Refresh normalized history after completing a workout.
setWorkouts(normalizeWorkoutHistory(completed));
      setNotice("Workout saved to Supabase.");
    }

// 03.11 - Advance the matching rotation after completion.
// Save retry information before attempting the update.
// Never repeat the completed workout save.
if (usesLegacyRotation(activeWorkout) && activeWorkout.rotation_id && activeWorkout.rotation_step_id) {
  const rotationTarget = {
    userId: user.id,
    save_version: 1,
    rotationId: activeWorkout.rotation_id,
    stepId: activeWorkout.rotation_step_id,
    position: activeWorkout.rotation_position,
    generation: activeWorkout.rotation_revision,
  };

  // 03.11.01 - Preserve recovery information.
  rememberPendingRotation(rotationTarget);

  try {
    await applyCompletedRotation(rotationTarget);
    setNotice("Workout saved and rotation advanced.");
  } catch (error) {
    setNotice(
      "Workout saved successfully, but the rotation " +
      "update needs attention: " + error.message
    );
  }
}

// 03.03 - Clear completed workout metadata.
try {
  localStorage.removeItem(`ironlog-active-workout:${user.id}`);
} catch {
  setNotice("Workout completed, but local metadata cleanup failed.");
}

setActiveWorkout(null);

// 03.03.01 - Remove the completed workout from cloud drafts.
setCloudDrafts(previous =>
  previous.filter(draft => draft.id !== data)
);

setTab("History");

    return data;
  }
  /**
   * 03.01 - Save or update a dated body-weight check-in.
   *
   * Converts pounds to kilograms before persistence.
   * Refreshes local state without duplicating the entry.
   *
   * @param {Object} entry - Check-in form values.
   * @returns {Promise<boolean>} Whether saving succeeded.
   */
  async function logWeight(entry) {
    if (weightSaving) return false;

    const value = Number(entry.weight);
    const weightKg = entry.unit === "lbs"
      ? value * KG_PER_LB
      : value;

    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      weightKg < 20 ||
      weightKg > 400
    ) {
      setNotice("Enter a valid body weight.");
      return false;
    }

    // 03.01.02 - Validate the actual calendar date.
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const parsedDate = datePattern.test(entry.date || "")
      ? new Date(`${entry.date}T12:00:00`)
      : null;

    const validDate =
      parsedDate !== null &&
      !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.getFullYear() === Number(entry.date.slice(0, 4)) &&
      parsedDate.getMonth() + 1 === Number(entry.date.slice(5, 7)) &&
      parsedDate.getDate() === Number(entry.date.slice(8, 10));

    const now = new Date();
    const todayLocal = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");

    if (!validDate || entry.date > todayLocal) {
      setNotice("Enter a valid check-in date, not in the future.");
      return false;
    }

    if (!["morning", "bedtime"].includes(entry.type)) {
      setNotice("Select Morning or Bedtime.");
      return false;
    }

    if (!supabase || !user) {
      setNotice("Sign in to save body weight.");
      return false;
    }

    setWeightSaving(true);

    try {
      const { data, error } = await saveBodyweightEntry(
        user.id,
        Number(weightKg.toFixed(4)),
        entry.date,
        entry.type
      );

      if (error) throw error;
      if (restoredDraftUser.current !== user.id || data.user_id !== user.id) return false;

      // 03.01.01 - Replace an existing matching check-in.
      setWeights(previous => [
        ...previous.filter(item =>
          !(
            item.user_id === data.user_id &&
            item.measurement_date === data.measurement_date &&
            item.check_in_type === data.check_in_type
          )
        ),
        data,
      ].sort((a, b) =>
        a.measurement_date.localeCompare(b.measurement_date) ||
        a.check_in_type.localeCompare(b.check_in_type)
      ));

      setNotice("Body weight saved.");
      return true;
    } catch (error) {
      setNotice(`Unable to save body weight: ${error.message}`);
      return false;
    } finally {
      setWeightSaving(false);
    }
  }
  // 04.02 - Resolve authentication before rendering account data.
  if (authLoading) return <div className="auth-shell"><div className="auth-card"><p className="muted">Loading IronLog...</p></div></div>;

  // 04.03 - Recovery takes priority over the signed-in Dashboard.
  if (recoveryMode) return <ResetPasswordPage
    recoveryReady={recoveryReady}
    recoveryError={recoveryError}
    finishRecovery={finishRecovery}
    cancelRecovery={cancelRecovery}
  />;

  // 04.04 - Show login/signup/recovery-request when signed out.
  if (!user) return <AuthPage />;

  // 04.01 - Create workouts for the currently signed-in account.
  const createEmptyWorkout = () => activeWorkout?.owner_user_id === user.id
    ? activeWorkout
    : startWorkout(user.id);

  const nav=[["Overview",Home],["Workouts",Dumbbell],["History",CalendarDays],["Progress",TrendingUp],["Settings",Settings]];
  return <div className="app-shell">
    <aside className={`sidebar ${mobileMenu?"open":""}`}>
      <div className="brand"><div className="brand-mark"><Dumbbell size={20}/></div><span>IRON<span className="accent">LOG</span></span></div>
      <div className="side-label">WORKSPACE</div>
      {nav.map(([n,I])=><button key={n} className={`nav-item ${tab===n?"active":""}`} onClick={()=>{setTab(n);setMobileMenu(false)}}><I size={18}/>{n}</button>)}
      <div className="sidebar-bottom"><div className="user-chip"><CircleUserRound/><div><b>{user.email?.split("@")[0]}</b><small>Personal account</small></div></div><button className="nav-item" onClick={signOut}><LogOut size={18}/>Sign out</button></div>
    </aside>
    <main className="main">
      <header className="topbar"><button className="icon-btn menu-btn" onClick={()=>setMobileMenu(!mobileMenu)}><Menu/></button><div><div className="eyebrow">TRAINING SPACE</div><div className="top-title">{tab}</div></div><div className="top-right"><span className="sync-pill"><span className="live-dot"/>{isCloudConfigured?"Cloud account":"Cloud setup"}</span><div className="avatar">{(user.email||"U")[0].toUpperCase()}</div></div></header>
      {notice && (
        <div className="notice global-notice">
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* 04.02 - Persistent completed-workout rotation recovery. */}
      {pendingRotationUpdate?.userId === user.id && (
        <div className="rotation-retry-panel">
          <div>
            <strong>Rotation update needs attention</strong>
            <p>
              Your workout was saved successfully.
              The rotation update has not been confirmed.
              You can retry without saving the workout again.
            </p>
          </div>

          <button
            type="button"
            className="primary"
            disabled={rotationRetryBusy || rotationBusy}
            onClick={retryRotationUpdate}
          >
            {rotationRetryBusy
              ? "Checking Rotation..."
              : "Retry Rotation Update"}
          </button>
        </div>
      )}

{pending && activeWorkout?.owner_user_id === user.id && (
  <div className="rotation-retry-panel" role="alert">
    A workout save needs confirmation. Your local entries are retained.
    {SESSION_V2 && <>
      <button disabled={versionBusy} onClick={() => saveVersion(
        JSON.parse(localStorage.getItem("ironlog-workout-draft:" + user.id)), false, true
      )}>Retry pending save</button>
      <button disabled={versionBusy} onClick={() => {
        if (!window.confirm("Stop retrying? The server may have saved this workout. Check cloud drafts and history before editing. Local entries will stay.")) return;
        const key = pendingKey(user.id, activeWorkout.cloud_id || activeWorkout.id);
        const body = localStorage.getItem(key);
        if (!body) return;
        localStorage.setItem(key + ":conflict:" + JSON.parse(body).p_context.request_id, body);
        localStorage.removeItem(key);
        setPending(false);
      }}>Keep local entries and review cloud</button>
    </>}
  </div>
)}
{versionBusy && <p role="status">Checking workout save...</p>}
{!versionBusy && (!pending || tab !== "Workouts") &&
  (!SESSION_V2 || defaults || tab !== "Workouts") &&
<Suspense fallback={<div className="content">Loading page...</div>}>
  {tab==="Overview" && <Dashboard
        workouts={workouts} weights={weights} weekCount={weekCount}
        totalVolume={totalVolume} prs={prs} latestWeight={latestWeight}
        weightUnit={weightUnit} setTab={setTab}
        onCheckIn={() => { setCheckInShortcut(true); setTab("Progress"); }}
        setActiveWorkout={setActiveWorkout} emptyWorkout={createEmptyWorkout}      />}      
      
{tab === "Workouts" && (
  <WorkoutsPage
    key={user.id}

    userId={user.id}
    workoutPlans={workoutPlans}
    workoutPlansLoading={workoutPlansLoading}
    workoutPlansBusy={workoutPlansBusy}
    onSavePlan={savePlan}
    onDeletePlan={removePlan}
    onStartPlan={startWorkoutFromPlan}
    workoutRotation={workoutRotation}
    rotationLoading={rotationLoading}
    rotationBusy={rotationBusy}
    onSaveRotation={saveRotation}
    onAdvanceRotation={advanceRotation}
    onStartSuggestedWorkout={startSuggestedWorkout}
    cloudDrafts={cloudDrafts.filter(draft => draft.user_id === user.id)}
    deletingDraft={deletingDraft}
    onDeleteCloudDraft={deleteCloudDraft}
    onPreviewCloudDraft={draft => loadDraft(draft, user.id, readSession)}


    cloudDraftsLoading={cloudDraftsLoading}
    onResumeCloudDraft={resumeCloudDraft}
    activeWorkout={activeWorkout}
    setActiveWorkout={setActiveWorkout}
    exerciseList={exerciseList}
    preferences={defaults}
    previousPerformance={previousPerformance}
    saveSession={saveSession}
    muscleFilter={muscleFilter}
    setMuscleFilter={setMuscleFilter}
    emptyWorkout={createEmptyWorkout}
    showExerciseForm={showExerciseForm}
    setShowExerciseForm={setShowExerciseForm}
    newExerciseName={newExerciseName}
    setNewExerciseName={setNewExerciseName}
    newExerciseMuscle={newExerciseMuscle}
    setNewExerciseMuscle={setNewExerciseMuscle}
    createExercise={createExercise}
    onCreateWorkoutExercise={createWorkoutExercise}
    busy={busy}
  />
)}

{tab==="History" && <HistoryPage
        workouts={workouts} setActiveWorkout={setActiveWorkout}
        setTab={setTab} emptyWorkout={createEmptyWorkout}
      />}
{tab==="Progress" && <ProgressPage
        key={user.id}
        checkIn={checkInShortcut}
        preferences={defaults}
        workouts={workouts.filter(workout => workout.user_id === user.id)}
        weights={weights}
        weightUnit={weightUnit}
        setWeightUnit={setWeightUnit}
        logWeight={logWeight}
        weightSaving={weightSaving}
      />}{tab==="Settings" && <SettingsPage user={user} signOut={signOut} />}
</Suspense>}
{SESSION_V2 && !defaults && tab === "Workouts" && <p role="status">Loading tracking preferences...</p>}
      <footer>IRONLOG <span>•</span> BUILT FOR YOUR NEXT REP</footer>
    </main>
    <nav className="mobile-nav">{nav.slice(0,4).map(([n,I])=><button key={n} className={tab===n?"active":""} onClick={()=>setTab(n)}><I size={19}/><small>{n}</small></button>)}</nav>
  </div>;
}
