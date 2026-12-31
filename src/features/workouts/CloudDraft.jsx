/** Lazy, read-only cloud preview. App owns resume and deletion. */
import { useState } from "react";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { displayDate } from "../../utils/progressInsights";
import RecordedSets from "../../components/RecordedSets";

// 01. Cache details only for this mounted draft revision.
export default function CloudDraft({ draft, preview, resume, remove }) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const count = draft.workout_exercises?.[0]?.count ?? 0;
  async function load() {
    setLoading(true);
    setError("");
    try {
      setDetails(await preview(draft));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }
  return <article className="cloud-item">
    <div className="cloud-row">
      <button type="button" aria-expanded={open} onClick={() => {
        setOpen(!open);
        if (!open && !details && !loading) load();
      }}>
        {open ? <ChevronUp size={17}/> : <ChevronDown size={17}/>}
        <span><strong>{draft.name}</strong>
          <small>{displayDate(draft.workout_date)} · {count} exercise{count === 1 ? "" : "s"}</small>
        </span>
      </button>
      <button type="button" className="primary" onClick={() => resume(draft)}>Resume</button>
      <button type="button" aria-label={"Delete draft " + draft.name} onClick={() => remove(draft)}>
        <Trash2 size={18}/>
      </button>
    </div>
    {open && <div>
      {loading && <small role="status">Loading sets…</small>}
      {error && <p role="alert">{error} <button className="secondary" onClick={load}>Retry</button></p>}
      {details?.notes && <p>Workout notes · {details.notes}</p>}
      {details && !details.workout_exercises.length && <small>No exercises recorded</small>}
      <div className="cloud-grid">{details && [...details.workout_exercises].sort((a,b) => a.position-b.position).map(card =>
        <section key={card.id}>
          <header><strong>{card.exercise_name}</strong><small>{card.workout_sets.length} {card.workout_sets.length===1 ? "set" : "sets"}</small></header>
          <RecordedSets card={card}/>
        </section>)}</div>
    </div>}
  </article>;
}
