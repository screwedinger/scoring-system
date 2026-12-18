import { phases, useClock } from "./clock";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  awards,
  expire,
  nextSeat,
  signed,
  type Action,
  type Game,
  type Seat,
} from "./game";
import { download } from "./exports";
const primary = {
  IDLE: ["start", "Open pounces"],
  POUNCING: ["close", "Close pounces"],
  BOUNCING: ["review", "Review awards"],
  POUNCE_REVIEW: ["commit", "Commit scores"],
  QUESTION_END: ["next", "Next question"],
};
export function Clock({
  deadline,
  remaining,
  now,
}: {
  deadline: number | null;
  remaining: number;
  now: number;
}) {
  return (
    <>
      {String(
        Math.ceil(
          Math.max(0, deadline === null ? remaining : deadline - now) / 1000,
        ),
      ).padStart(2, "0")}
      s
    </>
  );
}
export function Brand() {
  return (
    <header>
      <strong>
        HEADRUSH<span> / </span>
      </strong>
      <small>QUIZ SCORER</small>
    </header>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <div className="row">
        <h2>{title}</h2>
        <button onClick={close} aria-label="Close dialog">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
type Props = {
  game: Game;
  dispatch: (a: Action) => void;
  controls?: ReactNode;
  reset?: () => void;
  offset?: number;
  busy?: boolean;
  error?: string;
};
export default function Console({
  game: g,
  dispatch,
  controls,
  reset,
  offset = 0,
  busy = false,
  error = "",
}: Props) {
  const now = useClock() + offset,
    b = expire(g.board, now);
  const [modal, show] = useState(""),
    [selected, select] = useState(1),
    [target, setTarget] = useState(""),
    [tab, setTab] = useState("Activity");
  const team = b.teams.find((t) => t.id === selected) ?? b.teams[0],
    direct = b.teams.find((t) => t.id === b.direct)!,
    next = b.teams.find((t) => t.id === nextSeat(b))!;
  const [command, label] = primary[b.phase],
    boundary = b.phase === "IDLE" || b.phase === "QUESTION_END";
  const seatAction = (id: number) => {
    if (b.phase === "POUNCING") dispatch({ type: "pounce", id });
    if (b.phase === "BOUNCING") dispatch({ type: "bounce", id });
    if (b.phase === "POUNCE_REVIEW") dispatch({ type: "grade", id });
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        modal ||
        busy ||
        document.querySelector("dialog[open], :popover-open") ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest(
            "input,textarea,select,[contenteditable=true],summary",
          ))
      )
        return;
      if (
        ![
          "Enter",
          " ",
          "0",
          "1",
          "2",
          "3",
          "4",
          "5",
          "6",
          "7",
          "8",
          "9",
        ].includes(e.key)
      )
        return;
      if (
        e.key === "Enter" &&
        e.target instanceof HTMLButtonElement &&
        e.target.dataset.primary !== "true"
      ) {
        if (e.repeat) e.preventDefault();
        return;
      }
      e.preventDefault();
      if (e.repeat) return;
      if (e.key === "Enter") dispatch({ type: command });
      else if (e.key === " ") {
        if (b.phase === "POUNCING") dispatch({ type: "timer" });
        else if (b.phase === "IDLE") dispatch({ type: "start" });
      } else {
        const t = b.teams[(Number(e.key) || 10) - 1];
        if (
          t?.active &&
          !(b.phase === "BOUNCING" && t.id in b.pounces) &&
          !(b.phase === "POUNCE_REVIEW" && !(t.id in b.pounces))
        )
          seatAction(t.id);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const openTeam = (t: Seat) => {
    select(t.id);
    setTarget(b.history.find((e) => e.id === b.qid)?.id ?? "");
    show("Team");
  };
  const split = Math.ceil(b.teams.length / 2),
    seats = [...b.teams.slice(0, split), ...b.teams.slice(split).reverse()];
  return (
    <main className="console" data-phase={b.phase}>
      <div className="mast">
        <section className="strip" aria-label="Question status">
          <b className="roundTag">
            Round {b.round} • Q{b.question}
          </b>
          <span>
            Direct<strong>{direct.name}</strong>
          </span>
          <span>
            Next<strong>{next.name}</strong>
          </span>
          <span>{phases[b.phase]}</span>
          <span className="direction">
            {b.round === 1 ? "↻ Clockwise" : "↺ Anti-clockwise"}
          </span>
        </section>
        <button className="menuTrigger" popoverTarget="board-menu">
          ☰ Menu
        </button>
        <nav
          id="board-menu"
          popover="auto"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a,button"))
              e.currentTarget.hidePopover();
          }}
        >
          {controls}
          <button onClick={() => show("Quiz setup")}>Setup</button>
          <button
            onClick={() => {
              setTab("Activity");
              show("Records");
            }}
          >
            Activity
          </button>
          <button
            onClick={() => {
              setTab("Question history");
              show("Records");
            }}
          >
            Question history
          </button>
          <button onClick={() => download(g, "csv")}>Export CSV</button>
          <button onClick={() => download(g, "json")}>Archive JSON</button>
        </nav>
      </div>
      <div className="phasePanel">
        <section className="bar">
          <div className="phaseTitle">
            <div>
              <small>
                {
                  {
                    IDLE: "Pounce window",
                    POUNCING: "Pounce window",
                    BOUNCING: "Bounce turn",
                    POUNCE_REVIEW: "Post-bounce reveal",
                    QUESTION_END: "Question complete",
                  }[b.phase]
                }
              </small>
              <h1>
                {b.phase === "IDLE"
                  ? "Ready for Question"
                  : phases[b.phase] + " · Question " + b.question}
              </h1>
            </div>
            <strong className="timer">
              <Clock {...b} now={now} />
            </strong>
          </div>
          <div className="actions">
            {b.phase === "POUNCING" && (
              <button onClick={() => dispatch({ type: "timer" })}>
                {b.deadline ? "Pause" : "Resume"} <kbd>Space</kbd>
              </button>
            )}
            <button
              data-primary="true"
              className="primary"
              disabled={busy}
              onClick={() => dispatch({ type: command })}
            >
              {label} <kbd>Enter</kbd>
            </button>
          </div>
        </section>
        <section
          className="seats"
          style={{
            gridTemplateColumns: "repeat(" + split + ", minmax(0,1fr))",
          }}
        >
          {seats.map((t) => {
            const p = b.pounces[t.id],
              bounce = t.id in b.bounce,
              review = b.phase === "POUNCE_REVIEW",
              eligible =
                t.active &&
                (b.phase === "POUNCING" ||
                  (b.phase === "BOUNCING" && !p) ||
                  (review && !!p));
            const text = !t.active
              ? "Inactive"
              : b.phase === "POUNCING"
                ? p
                  ? "Pounce recorded"
                  : "Record pounce"
                : b.phase === "BOUNCING"
                  ? p
                    ? "Pounced · ineligible"
                    : bounce
                      ? "Selected · " + signed(b.bounce[t.id])
                      : "Select bounce"
                  : review
                    ? p
                      ? p === "incorrect"
                        ? "Incorrect −10"
                        : p === "pending"
                          ? "Pending +15"
                          : "Correct +15"
                      : bounce
                        ? "Bounce " + signed(b.bounce[t.id])
                        : "No award"
                    : b.phase === "QUESTION_END"
                      ? "Confirmed"
                      : "Ready";
            return (
              <article
                key={t.id}
                data-seat={t.id}
                data-mark={
                  p
                    ? review && p !== "incorrect"
                      ? "correct"
                      : "pounced"
                    : bounce
                      ? "bounce"
                      : undefined
                }
                className={t.id === b.direct ? "direct" : ""}
              >
                <div className="row">
                  <small>[{t.id}]</small>
                  {t.id === b.direct && <b className="amber">DIRECT</b>}
                  <button
                    aria-label={"Edit " + t.name}
                    onClick={() => openTeam(t)}
                  >
                    •••
                  </button>
                </div>
                <h3>{t.name}</h3>
                <div className="seatFoot">
                  <strong className="score" data-sign={Math.sign(t.score)}>
                    {t.score}
                  </strong>
                  {b.phase !== "IDLE" && b.phase !== "QUESTION_END" && (
                    <button
                      className={
                        p === "incorrect"
                          ? "negative"
                          : p || bounce
                            ? "positive"
                            : ""
                      }
                      disabled={!eligible || busy}
                      onClick={() => seatAction(t.id)}
                    >
                      {text} {eligible && <kbd>{t.id % 10}</kbd>}
                    </button>
                  )}
                  {b.phase === "BOUNCING" && bounce && (
                    <input
                      key={b.bounce[t.id]}
                      aria-label={"Bounce points " + t.name}
                      type="number"
                      step="any"
                      defaultValue={b.bounce[t.id]}
                      onBlur={(e) => {
                        if (
                          e.target.value !== "" &&
                          +e.target.value !== b.bounce[t.id]
                        )
                          dispatch({
                            type: "points",
                            id: t.id,
                            value: +e.target.value,
                          });
                      }}
                    />
                  )}
                </div>
              </article>
            );
          })}
        </section>
        {b.phase === "POUNCE_REVIEW" && (
          <section className="preview">
            <strong>Commit preview</strong>{" "}
            {awards(b)
              .map((a) => a.team.name + " " + signed(a.points))
              .join(" · ") || "No points"}
            <small>Pending pounces receive +15.</small>
          </section>
        )}
      </div>
      <div className="status">
        <span role="status">
          {error || g.feedback || "Ready for the first question"}
        </span>
        <button
          disabled={busy || !g.undo.length}
          onClick={() => dispatch({ type: "undo" })}
        >
          Undo
        </button>
        <button
          disabled={busy || !g.redo.length}
          onClick={() => dispatch({ type: "redo" })}
        >
          Redo
        </button>
      </div>
      {modal && (
        <Modal
          title={modal === "Team" ? team.name : modal}
          close={() => show("")}
        >
          {modal === "Records" && (
            <div className="lower">
              <div className="row">
                <nav>
                  {["Activity", "Question history"].map((x) => (
                    <button
                      aria-pressed={tab === x}
                      key={x}
                      onClick={() => setTab(x)}
                    >
                      {x}
                    </button>
                  ))}
                </nav>
              </div>
              {tab === "Activity" ? (
                <ul>
                  {g.activity.length ? (
                    g.activity.map((e, i) => <li key={i}>{e}</li>)
                  ) : (
                    <li>No team changes or corrections yet.</li>
                  )}
                </ul>
              ) : (
                <ul>
                  {!b.history.length && <li>No questions committed yet.</li>}
                  {b.history.map((e, i) => (
                    <li key={e.id ?? i}>
                      <strong>
                        {e.roundName}{" "}
                        {e.questionNumber ? "· Q" + e.questionNumber : ""}
                      </strong>{" "}
                      {e.directTeamName && " · Direct " + e.directTeamName}
                      <p>
                        {[
                          ...(e.bounceResult ?? []).map(
                            (r) =>
                              "Bounce · " + r.teamName + " " + signed(r.points),
                          ),
                          ...(e.pounceResults ?? []).map(
                            (r) =>
                              "Pounce · " + r.teamName + " " + signed(r.points),
                          ),
                          ...(e.specialRoundResults ?? []).map(
                            (r) => r.teamName + " " + signed(r.points),
                          ),
                        ].join(" / ") || "No awards"}
                      </p>
                      {e.corrections?.map((x, i) => (
                        <p key={i}>{x}</p>
                      ))}
                      {e.id && (
                        <button
                          onClick={() => {
                            setTarget(e.id!);
                            show("Correction");
                          }}
                        >
                          Correct question
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {modal === "Quiz setup" && (
            <>
              <p>
                Roster changes take effect between questions. Inactive teams
                keep their seats, scores and history.
              </p>
              <div className="actions">
                {[8, 9, 10].map((n) => (
                  <button
                    key={n}
                    disabled={!boundary}
                    onClick={() => dispatch({ type: "count", value: n })}
                  >
                    {n} teams
                  </button>
                ))}
              </div>
              <div className="actions">
                <button
                  disabled={!boundary}
                  onClick={() =>
                    dispatch({ type: "round", value: b.round === 1 ? 2 : 1 })
                  }
                >
                  Switch to round {b.round === 1 ? 2 : 1}
                </button>
                <button onClick={() => dispatch({ type: "reveal" })}>
                  {b.reveal ? "Hide" : "Reveal"} standings
                </button>
              </div>
              <button onClick={() => show("Special round")}>
                Special round
              </button>
              <button onClick={() => show("Quiz details")}>Quiz details</button>
              {reset && (
                <button onClick={() => show("Start fresh?")}>New quiz</button>
              )}
            </>
          )}
          {modal === "Quiz details" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                dispatch({
                  type: "details",
                  text: JSON.stringify(
                    Object.fromEntries(new FormData(e.currentTarget)),
                  ),
                });
                show("");
              }}
            >
              {["quizName", "organizer", "quizmaster", "venue", "notes"].map(
                (k) => (
                  <label key={k}>
                    {k === "quizName" ? "Quiz name" : k}
                    <input name={k} defaultValue={g.details[k]} />
                  </label>
                ),
              )}
              <button>Save details</button>
            </form>
          )}
          {modal === "Start fresh?" && (
            <>
              <p>
                Download the archive to keep this quiz before starting a new
                one.
              </p>
              <button onClick={() => download(g, "json")}>Archive JSON</button>
              <button
                onClick={() => {
                  reset?.();
                  show("");
                }}
              >
                Start fresh quiz
              </button>
            </>
          )}
          {modal === "Special round" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const d = new FormData(e.currentTarget);
                dispatch({
                  type: "special",
                  text: String(d.get("title")),
                  amounts: Object.fromEntries(
                    b.teams.map((t) => [t.id, Number(d.get(String(t.id)))]),
                  ),
                });
                show("");
              }}
            >
              <label>
                Round title
                <input name="title" required />
              </label>
              {b.teams.map((t) => (
                <label key={t.id}>
                  {t.name}
                  <input type="number" step="any" name={String(t.id)} />
                </label>
              ))}
              <button>Apply scores</button>
            </form>
          )}
          {modal === "Team" && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  dispatch({
                    type: "rename",
                    id: team.id,
                    text: String(new FormData(e.currentTarget).get("name")),
                  });
                  show("");
                }}
              >
                <label>
                  Team name
                  <input
                    name="name"
                    required
                    maxLength={100}
                    defaultValue={team.name}
                  />
                </label>
                <button>Save name</button>
              </form>
              <div className="actions">
                <button
                  disabled={!boundary || !team.active}
                  onClick={() => {
                    dispatch({ type: "direct", id: team.id });
                    show("");
                  }}
                >
                  Make direct
                </button>
                <button
                  disabled={!boundary}
                  onClick={() => {
                    dispatch({ type: "active", id: team.id });
                    show("");
                  }}
                >
                  {team.active ? "Mark inactive" : "Reactivate"}
                </button>
              </div>
              <p>Inactive teams keep their score and skip future turns.</p>
              <div className="actions">
                {[-5, 5].map((v) => (
                  <button
                    key={v}
                    onClick={() => {
                      dispatch({ type: "adjust", id: team.id, value: v });
                      show("");
                    }}
                  >
                    {signed(v)}
                  </button>
                ))}
              </div>
            </>
          )}
          {(modal === "Team" || modal === "Correction") && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const d = new FormData(e.currentTarget);
                dispatch({
                  type: "adjust",
                  id: Number(d.get("team") ?? team.id),
                  value: Number(d.get("amount")),
                  text: String(d.get("reason")),
                  target,
                });
                show("");
              }}
            >
              {modal === "Correction" && (
                <label>
                  Team
                  <select name="team">
                    {b.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Exact adjustment
                <input required type="number" step="any" name="amount" />
              </label>
              <label>
                Reason (optional)
                <input name="reason" />
              </label>
              <button>Apply adjustment</button>
            </form>
          )}
          <p role="status">{error || g.feedback}</p>
        </Modal>
      )}
    </main>
  );
}
