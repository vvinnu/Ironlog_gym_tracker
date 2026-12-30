
import { useEffect, useRef, useState } from "react";
import { Plus, Save, ChevronDown, ChevronUp, X } from "lucide-react";
import "./WorkoutLogger.css";
import TrackingRows from "./TrackingRows.jsx";
import { SESSION_V2 } from "../utils/sessionV2.js";
import { copyTrackingRows, fields, setIssues, trackingPayload } from "../utils/trackingModes.js";
import { DEFAULT_EXERCISE_UNIT, convertWeight, displayMeasurement } from "../utils/exerciseWeights";

const blankRows = (length = 3) =>
  Array.from({ length }, () => ({
    id: crypto.randomUUID(),
    weight: "",
    reps: "",
  }));

export default function WorkoutLogger({
  userId,
  preferences,
  workout,
  onRemove,
  exercises,
  previousPerformance = {},
  initialCards = null,
  onSaveExercise,
  onCreateExercise,
  onSaveWorkout,
}) {
// ============================================================
// 01. ACCOUNT-SPECIFIC WORKOUT DRAFT
// ============================================================

// 01.01 - Each account uses a separate localStorage key.
const draftKey = `ironlog-workout-draft:${userId}`;

// 01.02 - Restore cloud cards when provided; otherwise use local draft.
const [cards, setCards] = useState(() => {
  if (Array.isArray(initialCards)) {
    return initialCards;
  }

  try {
    const saved = localStorage.getItem(draftKey);
    const parsed = saved ? JSON.parse(saved) : [];

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
});
// 01.03 - Workout logger UI state.
const [search, setSearch] = useState("");
const [searchOpen, setSearchOpen] = useState(false);
const [customForm, setCustomForm] = useState(null);
const [creating, setCreating] = useState(false);
const [createError, setCreateError] = useState("");
const [message, setMessage] = useState("");
const [busy, setBusy] = useState(false);

const logger = useRef(null);
const [review, setReview] = useState(null);
const issues = review ? setIssues(cards, review.includeEmpty) : [];

useEffect(() => {
  if (!review) return;
  const target = logger.current?.querySelector(".tracking-sets input[aria-invalid=true]");
  target?.scrollIntoView({behavior:"smooth", block:"center"});
}, [review]);

// 01.04 - Automatically save unfinished changes locally.
useEffect(() => {
  try {
    localStorage.setItem(draftKey, JSON.stringify(cards));
  } catch {
    setMessage(
      "Unable to save draft locally. Avoid refreshing this page."
    );
  }
}, [cards, draftKey]);

  const updateCard = (id, change) => {
    setCards(previous =>
      previous.map(card =>
        card.id === id ? change(card) : card
      )
    );
  };

  // Review only entered rows when adding. Completion also requires a set on each card.
  function reviewSets(includeEmpty) {
    const problems = setIssues(cards, includeEmpty);
    if (!problems.length) return true;
    const summary = problems.map(issue => issue.message).join("\n");
    if (includeEmpty) {
      window.alert("Review these sets before completing your workout.\n\n" + summary);
    } else if (window.confirm(summary + "\n\nOK to continue adding with an incomplete draft, or Cancel to review.")) {
      return true;
    }
    setSearchOpen(false);
    logger.current?.querySelector(".ironlog-search input")?.blur();
    setCards(current => current.map(card => problems.some(issue => issue.cardId === card.id)
      ? {...card, collapsed:false, rows:card.rows.length ? card.rows : blankRows(1)}
      : card));
    setReview({includeEmpty});
    return false;
  }

  const addExercise = (exercise, reviewed = false) => {
    if (cards.some(c => c.exercise_id === exercise.id)) {
      setMessage("This exercise is already in your workout.");
      return;
    }

    if (!reviewed && cards.length && !reviewSets(false)) return;
    setReview(null);
    setCards(previous => [
      ...previous,
      {
        id: crypto.randomUUID(),
        exercise_id: exercise.id,
        name: exercise.name,
        tracking_mode: SESSION_V2 ? preferences?.[exercise.id]?.tracking_mode || previousPerformance[exercise.id]?.tracking_mode || "standard" : "standard",
        weight_unit: preferences?.[exercise.id]?.weight_unit || previousPerformance[exercise.id]?.weight_unit || DEFAULT_EXERCISE_UNIT,
        rows: blankRows(),
        collapsed: false,
        previousCollapsed: false,
        saved: false,
      },
    ]);

    setSearch("");
    setSearchOpen(false);
    setMessage("");
  };

  // 02.01 - Create a private exercise without leaving the active workout.
  const submitCustomExercise = async () => {
    if (creating || busy || !customForm) return;
    if (!reviewSets(false)) return;
    setCreating(true);
    setCreateError("");
    try {
      const exercise = await onCreateExercise(customForm);
      addExercise(exercise, true);
      setCustomForm(null);
    } catch (error) {
      setCreateError(error.message || "Unable to create exercise.");
    } finally {
      setCreating(false);
    }
  };

  // 02.02 - Convert existing entries without changing their physical load.
  const changeUnit = (card, unit) => {
    const from = card.weight_unit || "kg";
    if (from === unit) return;
    updateCard(card.id, current => ({
      ...current, weight_unit: unit, saved: false,
      rows: current.rows.map(row => {
        const source = row.originalLoad || { weight: row.weight, unit: from };
        return { ...row, originalLoad: source, weight: convertWeight(source.weight, source.unit, unit) };
      }),
    }));
  };

  const updateSet = (cardId, rowId, field, value) => {
    updateCard(cardId, card => ({
      ...card,
      saved: false,
      rows: card.rows.map(row =>
        row.id === rowId
          ? { ...row, [field]: value, originalLoad: field === "weight" ? undefined : row.originalLoad }
          : row
      ),
    }));
  };

  const addSet = cardId => {
    updateCard(cardId, card => ({
      ...card,
      saved: false,
      rows: [
        ...card.rows,
        {
          id: crypto.randomUUID(),
          weight: "",
          reps: "",
        },
      ],
    }));
  };

  const copyPreviousSets = card => {
    const previous = previousPerformance[card.exercise_id];

    if (!previous || !previous.sets?.length) {
      setMessage("No previous sets available to copy.");
      return;
    }

    const mode = previous.tracking_mode || "standard";
    let copied;
    try {
      copied = copyTrackingRows(previous, card.weight_unit, card.rows);
    } catch (error) {
      setMessage(error.message);
      return;
    }
    const setFields = [...fields[card.tracking_mode || "standard"], "duration_seconds", "distance_km"];
    const hasSetData = card.rows.some(row =>
      row.cloud_id || setFields.some(key => row[key] != null && row[key] !== "")
    );
    if (hasSetData && mode === (card.tracking_mode || "standard") &&
        copied.length === card.rows.length && copied.every((row, index) =>
          setFields.every(key => String(row[key] ?? "") === String(card.rows[index][key] ?? ""))
        )) {
      setMessage("Today's sets already match the previous measurements.");
      return;
    }
    const layout = mode === "timed" ? "Weight + Duration" : mode === "standard" ? "standard" : `${mode}-weight unilateral`;
    if (hasSetData && !window.confirm(
      `Replace today's sets for ${card.name} with ${copied.length} previous ${layout} ${copied.length === 1 ? "set" : "sets"}? ` +
      "Only measurements and set count are copied. Today's notes stay in place."
    )) return;

    if (SESSION_V2) {
      const rows = copied.map(row => ({...row, id:crypto.randomUUID()}));
      onRemove(null, card.rows);
      updateCard(card.id, c => ({...c, tracking_mode:mode, rows, saved:false}));
      setMessage("");
      return;
    }

    const copiedRows = [...previous.sets]
      .sort((a, b) => a.set_number - b.set_number)
      .map((set, index) => ({
        id: crypto.randomUUID(),
        notes: card.rows[index]?.notes,
        weight:
          set.weight_kg == null
            ? ""
            : convertWeight(set.weight ?? set.weight_kg, set.weight_unit || "kg", card.weight_unit || "kg"),
        reps:
          set.reps == null
            ? ""
            : String(set.reps),
      }));

    updateCard(card.id, current => ({
      ...current,
      rows: copiedRows,
      saved: false,
    }));

    setMessage(
      `${copiedRows.length} previous sets copied into ${card.name}. ` +
      "You can now edit them before saving."
    );
  };

  const togglePreviousPerformance = cardId => {
    updateCard(cardId, card => ({
      ...card,
      previousCollapsed: !card.previousCollapsed,
    }));
  };

  /**
   * 02.01 - Toggle previous workout notes for one exercise.
   *
   * Notes are read-only and belong to the same historical
   * workout used for the previous performance reference.
   *
   * @param {string} cardId - Current exercise card ID.
   */
  const togglePreviousNotes = cardId => {
    updateCard(cardId, card => ({
      ...card,
      previousNotesExpanded: !card.previousNotesExpanded,
    }));
  };

  const prepareSets = (card, draft) => {
    const filled = row =>
      row.weight.trim() !== "" ||
      row.reps.trim() !== "";

    const entered = card.rows
      .map((row, index) => ({ ...row, index }))
      .filter(filled);

    for (const row of entered) {
      if (
        (row.weight !== "" &&
          (!Number.isFinite(Number(row.weight)) ||
            Number(row.weight) < 0)) ||
        (row.reps !== "" &&
          (!Number.isInteger(Number(row.reps)) ||
            Number(row.reps) < (draft ? 0 : 1)))
      ) {
        throw new Error(`Invalid values in ${card.name}.`);
      }
    }

    return entered.map((row, index) => ({
      set_number: index + 1,
      weight:
        row.weight === "" ? null : Number(row.weight),
      reps:
        row.reps === "" ? null : Number(row.reps),
    }));
  };

  const buildPayload = (draft = false) => {
    if (SESSION_V2) return cards.map(card => trackingPayload(card, {draft}));
    if (cards.some(card => card.tracking_mode && card.tracking_mode !== "standard")) {
      throw new Error("Keep this side-specific draft for the updated editor.");
    }
    return cards.map(card => ({
      exercise_id: card.exercise_id,
      weight_unit: card.weight_unit || "kg",
      sets: prepareSets(card, draft),
    }));
  };

  const saveExercise = async card => {
    if (busy) return;

    try {
      const payload = buildPayload(true);

      setBusy(true);
      setMessage("");

      if (SESSION_V2) return await onSaveExercise(cards);
      await onSaveExercise(payload);

      setCards(previous =>
        previous.map(item => ({
          ...item,
          saved: true,
        }))
      );

      setMessage(`${card.name}: workout draft saved to Supabase.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const saveWorkout = async () => {
    if (busy || !reviewSets(true)) return;

    try {
      const payload = buildPayload();

      if (!payload.some(item => item.sets.length > 0)) {
        throw new Error("Record at least one set.");
      }

      setBusy(true);
      setMessage("");

      if (SESSION_V2) return await onSaveWorkout(cards);
      await onSaveWorkout(payload);

      localStorage.removeItem(draftKey);
      setCards([]);
      setMessage("Workout saved successfully.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  
  const removeExercise = card => {
    if (
      (SESSION_V2 || card.rows.some(r => r.weight !== "" || r.reps !== "")) &&
      !window.confirm(
        `Remove ${card.name} and its entered sets?`
      )
    ) return;

    if (SESSION_V2) onRemove(card, card.rows);
    setCards(previous =>
      previous.filter(item => item.id !== card.id)
    );
  };

  if (!SESSION_V2 && (workout?.last_request_id || workout?.save_version === 2 ||
      cards.some(card => card.tracking_mode && card.tracking_mode !== "standard"))) {
    return <p role="alert">Your draft is retained. Resume with the updated editor.</p>;
  }
  return (
    <div className="ironlog-logger" ref={logger}>
      <h2>Workout in progress</h2>

      <div className="ironlog-search" onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setSearchOpen(false);
      }} onKeyDown={e => { if (e.key === "Escape") setSearchOpen(false); }}>
        <input
          value={search}
          disabled={busy || creating || !!customForm}
          onFocus={() => setSearchOpen(true)}
          onClick={() => setSearchOpen(true)}
          onChange={e => { setSearch(e.target.value); setSearchOpen(true); }}
          placeholder="Search and add exercise..."
          aria-label="Search exercises"
          aria-expanded={searchOpen && !customForm}
        />
        {searchOpen && !customForm && (
          <div className="ironlog-results">
            <button type="button" className="ironlog-custom-option" disabled={busy}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                setCustomForm({ name: search.trim(), primary: "", secondary: "", equipment: "" });
                setCreateError(""); setSearchOpen(false);
              }}>
              <Plus size={16} /> Add Custom Exercise
            </button>
            {exercises.filter(e => e.name.toLowerCase().includes(search.trim().toLowerCase())).map(exercise => (
              <button type="button" key={exercise.id} disabled={busy}
                onMouseDown={e => e.preventDefault()}
                onClick={() => addExercise(exercise)}>
                <Plus size={16} />{exercise.name}
              </button>
            ))}
          </div>
        )}
        {customForm && (
          <div className="ironlog-custom-form">
            <h3>Add Custom Exercise</h3>
            {[["name", "Exercise name *"], ["primary", "Primary muscle (optional)"],
              ["secondary", "Secondary muscles (optional, comma separated)"], ["equipment", "Equipment (optional)"]].map(([field,label]) => (
              <label key={field}>{label}
                <input value={customForm[field]} disabled={creating} maxLength={field === "name" ? 120 : undefined}
                  onChange={e => setCustomForm(prev => ({ ...prev, [field]: e.target.value }))} />
              </label>
            ))}
            {createError && <p role="alert">{createError}</p>}
            <div className="ironlog-custom-actions">
              <button type="button" disabled={creating} onClick={() => { setCustomForm(null); setCreateError(""); }}>Cancel</button>
              <button type="button" className="primary" disabled={creating || busy || !customForm.name.trim()}
                onClick={submitCustomExercise}>{creating ? "Creating..." : "Create & Add to Workout"}</button>
            </div>
          </div>
        )}
      </div>

      {cards.map(card => (
        <div className={card.collapsed ? "ironlog-card is-collapsed" : "ironlog-card"} key={card.id}>
          <div className="ironlog-card-header">
            <div>

              <h3>{card.name}</h3>

              {/* 04.01 - Show planned targets as guidance only. */}
              {!card.collapsed && (card.target_sets || card.target_reps) && (
                <small
                  style={{
                    display: "block",
                    marginBottom: "4px",
                  }}
                >
                  Target: {card.target_sets || card.rows.length} sets
                  {card.target_reps
                    ? ` × ${card.target_reps} reps`
                    : ""}
                </small>
              )}

              <small>
                {card.saved ? "Draft saved" : "Unsaved changes"}
              </small>

            </div>

            <div className="ironlog-actions">
              <button
                aria-expanded={!card.collapsed}
                aria-label={card.collapsed ? "Expand exercise" : "Collapse exercise"}
                onClick={() =>
                  updateCard(card.id, c => ({
                    ...c,
                    collapsed: !c.collapsed,
                  }))
                }
              >
                {card.collapsed
                  ? <ChevronDown size={18} />
                  : <ChevronUp size={18} />}
              </button>

              <button
                aria-label="Remove exercise"
                onClick={() => removeExercise(card)}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {!card.collapsed && (
            <>
              {(() => {
                const previous =
                  previousPerformance[card.exercise_id];

                return (
                  <div
                    className="ironlog-previous-performance"
                    style={{
                      marginBottom: "18px",
                      padding: "14px",
                      border: "1px solid #303746",
                      borderRadius: "10px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "12px",
                      }}
                    >
                      <div>
                        <strong>Previous Performance</strong>

                        {previous && (
                          <div
                            style={{
                              fontSize: "12px",
                              opacity: 0.7,
                              marginTop: "4px",
                            }}
                          >
                            {previous.workout_name || "Workout"}
                            {" · "}
                            {previous.workout_date}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        aria-label={
                          card.previousCollapsed
                            ? "Expand previous performance"
                            : "Collapse previous performance"
                        }
                        aria-expanded={!card.previousCollapsed}
                        onClick={() =>
                          togglePreviousPerformance(card.id)
                        }
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "5px",
                        }}
                      >
                        {card.previousCollapsed ? (
                          <ChevronDown size={16} />
                        ) : (
                          <ChevronUp size={16} />
                        )}

                        {card.previousCollapsed
                          ? "Expand"
                          : "Collapse"}
                      </button>
                    </div>

                    {!card.previousCollapsed && (
                      <div style={{ marginTop: "14px" }}>
                        {previous?.sets?.length ? (
                          <>
                            <div className="ironlog-set-grid">
                              <strong>Set</strong>
                              <strong>Weight</strong>
                              <strong>{previous.tracking_mode === "timed" ? "Time (mm:ss)" : "Reps"}</strong>

                              {[...previous.sets]
                                .sort(
                                  (a, b) =>
                                    a.set_number - b.set_number
                                )
                                .map((set, index) => (
                                  <div
                                    className="ironlog-set-row"
                                    key={index}
                                  >
                                    <span>{set.set_number}</span>

                                    <span>
                                      {displayMeasurement(set, "weight")}
                                    </span>

                                    <span>
                                      {displayMeasurement(set, "reps")}
                                    </span>
                                  </div>
                                ))}
                            </div>

                            <button
                              type="button"
                              className="ironlog-add-set"
                              disabled={busy || (!SESSION_V2 && previous.tracking_mode !== "standard")}
                              onClick={() =>
                                copyPreviousSets(card)
                              }
                              style={{ marginTop: "12px" }}
                            >
                              <Save size={16} />
                              {SESSION_V2 || previous.tracking_mode === "standard"
                                ? "Copy to Today's Sets"
                                : "Side-specific sets require the updated editor"}
                            </button>
                          </>
                        ) : (
                          <p
                            style={{
                              opacity: 0.7,
                              fontSize: "13px",
                            }}
                          >
                            No previous performance recorded.
                          </p>
                        )}

                        {/* 02.02 - Optional notes from the
                            same previous workout session. */}
                        {previous && (
                          <div
                            className="ironlog-previous-notes"
                            style={{
                              marginTop: "14px",
                              paddingTop: "12px",
                              borderTop: "1px solid #303746",
                            }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                togglePreviousNotes(card.id)
                              }
                              aria-expanded={
                                Boolean(card.previousNotesExpanded)
                              }
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "12px",
                                width: "100%",
                                padding: "8px 0",
                                background: "transparent",
                                border: "none",
                                color: "#c9d2df",
                                cursor: "pointer",
                                textAlign: "left",
                              }}
                            >
                              <span
                                style={{
                                  fontSize: "13px",
                                  fontWeight: 600,
                                }}
                              >
                                Previous workout notes
                              </span>

                              {card.previousNotesExpanded ? (
                                <ChevronUp size={16} />
                              ) : (
                                <ChevronDown size={16} />
                              )}
                            </button>

                            {card.previousNotesExpanded && (
                              <div
                                style={{
                                  padding: "12px",
                                  marginTop: "6px",
                                  background: "#0e141d",
                                  border: "1px solid #303746",
                                  borderRadius: "8px",
                                  color: "#c9d2df",
                                  fontSize: "13px",
                                  lineHeight: 1.6,
                                  whiteSpace: "pre-wrap",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {[previous.workout_notes?.trim(),
                                  previous.exercise_notes && `Exercise: ${previous.exercise_notes}`,
                                  ...previous.sets.filter(set => set.notes).map(set => `Set ${set.set_number}: ${set.notes}`),
                                ].filter(Boolean).join("\n") ||
                                  "No notes recorded for this session."}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {SESSION_V2 ? <TrackingRows card={card} disabled={busy}
                issues={issues.filter(issue => issue.cardId === card.id)}
                onChange={changed => updateCard(card.id, () => changed)}
                onRemove={row => {
                  if (!window.confirm("Remove this set and its measurements?")) return;
                  onRemove(null, [row]);
                  updateCard(card.id, c => ({...c, saved:false, rows:c.rows.filter(r => r.id !== row.id)}));
                }} /> : <>
              <div className="ironlog-unit-toggle" role="group" aria-label={`Weight unit for ${card.name}`}>
                { ["kg", "lbs"].map(unit => (
                  <button key={unit} type="button" disabled={busy}
                    aria-pressed={(card.weight_unit || "kg") === unit}
                    onClick={() => changeUnit(card, unit)}>{unit}</button>
                )) }
              </div>
              <div className="ironlog-set-grid">
                <strong>Set</strong>
                <strong>Weight ({card.weight_unit || "kg"})</strong>
                <strong>Reps</strong>

                {card.rows.map((row, index) => (
                  <div
                    className="ironlog-set-row"
                    key={row.id}
                  >
                    <span>{index + 1}</span>

                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="—"
                      value={row.weight}
                      onChange={e =>
                        updateSet(
                          card.id, row.id,
                          "weight", e.target.value
                        )
                      }
                    />

                    <input
                      type="number"
                      min="1"
                      step="1"
                      placeholder="—"
                      value={row.reps}
                      onChange={e =>
                        updateSet(
                          card.id, row.id,
                          "reps", e.target.value
                        )
                      }
                    />
                  </div>
                ))}
              </div>

              <button
                className="ironlog-add-set"
                onClick={() => addSet(card.id)}
              >
                <Plus size={16} /> Add another set
              </button>
              </>}

              <button
                className="ironlog-save-exercise"
                disabled={busy}
                onClick={() => saveExercise(card)}
              >
                <Save size={16} /> Save Exercise
              </button>
            </>
          )}
        </div>
      ))}

      {SESSION_V2 && !cards.length && workout.removed_card_ids?.length > 0 &&
        <button disabled={busy} onClick={() => saveExercise({})}>Save removals</button>}
      {message && <p role="status">{message}</p>}

      <button
        className="ironlog-save-workout"
        disabled={busy || !cards.length}
        onClick={saveWorkout}
      >
        Save Workout
      </button>
    </div>
  );
}
