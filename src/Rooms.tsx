import { useClock, phases } from "./clock";
import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import Console, { Brand, Clock } from "./Console";
import { act, type Action, type Board, type Game } from "./game";

type Identity = { code: string; token: string };
type Device = {
  id: string;
  team: number;
  approved: boolean;
  replaced?: boolean;
};
type HostState = {
  game: Game;
  devices: Device[];
  revision: number;
  now: number;
};
export type PublicState = {
  round: number;
  question: number;
  qid: string;
  phase: Board["phase"];
  direct: string;
  deadline: number | null;
  remaining: number;
  teams: { id: number; name: string; active: boolean; score?: number }[];
  now: number;
  phone?: Device;
  receipt?: { id: string };
};
type Manual = {
  batch: string;
  revision: number;
  game: Game;
  actions: { action: Action; time: number; qid: string }[];
};
async function request(code: string, key = "", body?: unknown) {
  const res = await fetch(
    "/api/rooms" + (code ? "/" + encodeURIComponent(code) : ""),
    {
      cache: "no-store",
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { Authorization: "Bearer " + key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
    },
  );
  if (!res.headers.get("content-type")?.includes("application/json")) {
    throw Error(
      "Online rooms are unavailable (HTTP " +
        res.status +
        "). Try again or use the offline quizmaster.",
    );
  }
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Room request failed");
  return data;
}
const message = (e: unknown) =>
  e instanceof TypeError || e instanceof DOMException
    ? "Connection error · reconnect and retry"
    : e instanceof Error
      ? e.message
      : "Connection error";
function cached<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function useRoom<T>(code: string, key: string, enabled = true) {
  const [state, setState] = useState<T | null>(() =>
      key && enabled ? cached<T>("room-view:" + code + ":" + key) : null,
    ),
    [error, setError] = useState(""),
    [offset, setOffset] = useState(0);
  const serial = useRef(0);
  const invalidate = useCallback(() => {
    serial.current++;
  }, []);
  const refresh = useCallback(async () => {
    const id = ++serial.current;
    try {
      const start = Date.now();
      const data = await request(code, key);
      if (id === serial.current) {
        setState(data);
        setOffset(data.now - (start + Date.now()) / 2);
        setError("");
        if (key)
          localStorage.setItem(
            "room-view:" + code + ":" + key,
            JSON.stringify(data),
          );
      }
    } catch (e) {
      if (id === serial.current) setError(message(e));
    }
  }, [code, key, serial]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await refresh();
      if (live) timer = setTimeout(poll, 1000);
    };
    void poll();
    window.addEventListener("online", refresh);
    return () => {
      live = false;
      clearTimeout(timer);
      invalidate();
      window.removeEventListener("online", refresh);
    };
  }, [enabled, refresh, invalidate]);
  return { state, error, offset, refresh };
}
export function Host() {
  const [identity, setIdentity] = useState<Identity | null>(() =>
      cached("headrush-host"),
    ),
    [count, setCount] = useState(10),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (identity)
    return (
      <HostRoom
        key={identity.code}
        identity={identity}
        leave={() => {
          localStorage.removeItem("headrush-host");
          setIdentity(null);
        }}
      />
    );
  return (
    <main className="narrow">
      <Brand />
      <h1>Create a room</h1>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const id = await request("", "", { count });
            localStorage.setItem("headrush-host", JSON.stringify(id));
            setIdentity(id);
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Team seats
          <select value={count} onChange={(e) => setCount(+e.target.value)}>
            {[8, 9, 10].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={busy}>
          Create room
        </button>
      </form>
      <p role="status">{error}</p>
      <a href="/">Offline quizmaster</a>
    </main>
  );
}
function HostRoom({
  identity: { code, token },
  leave,
}: {
  identity: Identity;
  leave: () => void;
}) {
  const manualKey = "manual:" + code;
  const [manual, setManual] = useState<Manual | null>(() => cached(manualKey)),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [panel, setPanel] = useState(false);
  const {
    state,
    error: network,
    refresh,
    offset,
  } = useRoom<HostState>(code, token, !manual);
  const pending = useRef(false);
  function saveManual(m: Manual) {
    localStorage.setItem(manualKey, JSON.stringify(m));
    setManual(m);
  }
  async function send(body: object) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    try {
      await request(code, token, body);
      setError("");
      await refresh();
      return true;
    } catch (e) {
      setError(message(e));
      await refresh();
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const game = manual?.game ?? state?.game;
  if (!game)
    return (
      <main className="narrow">
        <Brand />
        <h1>Opening room {code}</h1>
        <p>{network || "Connecting…"}</p>
      </main>
    );
  function dispatch(action: Action) {
    if (manual) {
      try {
        const time = Date.now();
        const updated = act(manual.game, action, time);
        saveManual({
          ...manual,
          game: updated,
          actions: [
            ...manual.actions,
            { action, time, qid: updated.board.qid },
          ],
        });
        setError("");
      } catch (e) {
        setError(message(e));
      }
    } else void send({ op: "act", revision: state!.revision, action });
  }
  const url = location.origin + "/join/" + code;
  const boundary = ["IDLE", "QUESTION_END"].includes(game.board.phase);
  return (
    <>
      <Console
        game={game}
        dispatch={dispatch}
        offset={manual ? 0 : offset}
        busy={busy}
        error={error || (!manual ? network : "")}
        controls={
          <>
            <button onClick={() => setPanel(true)}>
              {manual ? "Manual play" : "Room " + code}
            </button>
            <a target="_blank" rel="noreferrer" href={"/display/" + code}>
              Projector ↗
            </a>
          </>
        }
      />
      {panel && (
        <RoomDialog close={() => setPanel(false)}>
          <h2>Room {code}</h2>
          <QRCodeSVG value={url} size={128} bgColor="#f5f1e7" />
          <p>
            <a href={url} target="_blank" rel="noreferrer">
              {url}
            </a>
          </p>
          <h3>Team phones</h3>
          {state?.devices.map((d) => (
            <div className="row" key={d.id}>
              <span>
                {game.board.teams.find((t) => t.id === d.team)?.name} ·{" "}
                {d.id.slice(0, 6)}
              </span>
              {d.approved ? (
                <b>Approved</b>
              ) : (
                <button
                  disabled={busy || !!manual}
                  onClick={() => send({ op: "approve", device: d.id })}
                >
                  Approve {game.board.teams.find((t) => t.id === d.team)?.name}
                </button>
              )}
            </div>
          ))}
          {!state?.devices.length && <p>Waiting for phones to join.</p>}
          <hr />
          {manual ? (
            <button
              disabled={!boundary || busy}
              onClick={async () => {
                if (
                  await send({
                    op: "sync",
                    revision: manual.revision,
                    batch: manual.batch,
                    actions: manual.actions,
                  })
                ) {
                  localStorage.removeItem(manualKey);
                  setManual(null);
                  setPanel(false);
                }
              }}
            >
              Sync manual questions
            </button>
          ) : (
            <button
              disabled={!boundary || busy}
              onClick={() => {
                saveManual({
                  batch: crypto.randomUUID(),
                  revision: state!.revision,
                  game: { ...game, undo: [], redo: [] },
                  actions: [],
                });
                setPanel(false);
              }}
            >
              Switch to manual play
            </button>
          )}
          <p>
            Switch between questions. In manual play the quizmaster records
            paper pounces until the completed questions sync.
          </p>
          <details>
            <summary>Leave room</summary>
            <p>This removes the host credential from this browser.</p>
            <button disabled={!!manual} onClick={leave}>
              Leave this room
            </button>
          </details>
          <p role="status">{error || network}</p>
        </RoomDialog>
      )}
    </>
  );
}
function RoomDialog({
  children,
  close,
}: {
  children: React.ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <button className="close" onClick={close}>
        Close
      </button>
      {children}
    </dialog>
  );
}
export function Screen({ s, offset = 0 }: { s: PublicState; offset?: number }) {
  const now = useClock() + offset,
    rank = [...s.teams].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return (
    <main className="screen">
      <Brand />
      <small>
        ROUND {s.round} / QUESTION {s.question}
      </small>
      <h1>{phases[s.phase]}</h1>
      <div className="bigtime">
        <Clock {...s} now={now} />
      </div>
      <h2>Direct · {s.direct}</h2>
      {rank[0]?.score !== undefined && (
        <ol>
          {rank.map((t) => (
            <li key={t.id}>
              {t.name}
              <strong>{t.score}</strong>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
export function Guest({
  code,
  display,
  joining,
}: {
  code: string;
  display: boolean;
  joining: boolean;
}) {
  const deviceKey = "phone:" + code,
    token = display ? "" : (localStorage.getItem(deviceKey) ?? "");
  const {
    state: s,
    error: network,
    refresh,
    offset,
  } = useRoom<PublicState>(code, token);
  const [selected, select] = useState(0),
    [result, setResult] = useState({ qid: "", text: "" }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const now = useClock() + offset;
  if (!s)
    return (
      <main className="narrow">
        <Brand />
        <p>{network || "Connecting…"}</p>
      </main>
    );
  if (display)
    return (
      <>
        <Screen s={s} offset={offset} />
        {network && <p role="status">{network}</p>}
      </>
    );
  const phone = s.phone,
    team = s.teams.find((t) => t.id === phone?.team);
  const receipt =
    s.receipt || (result.qid === s.qid && result.text === "Pounce recorded");
  if (!phone || phone.replaced)
    return (
      <main className="narrow">
        <Brand />
        <small>ROOM {code}</small>
        <h1>Join your team</h1>
        {phone?.replaced && <p>Your submitting phone was replaced.</p>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              const r = await request(code, "", {
                op: "join",
                team: selected || s.teams.find((t) => t.active)?.id,
              });
              localStorage.setItem(deviceKey, r.token);
              location.assign("/play/" + code);
            } catch (e) {
              setError(message(e));
              setBusy(false);
            }
          }}
        >
          <label>
            Team
            <select
              value={selected || s.teams.find((t) => t.active)?.id}
              onChange={(e) => select(+e.target.value)}
            >
              {s.teams
                .filter((t) => t.active)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
          <button className="primary" disabled={busy}>
            Request approval
          </button>
        </form>
        <p>{error || network}</p>
      </main>
    );
  if (joining && phone.approved)
    return (
      <main className="narrow">
        <Brand />
        <a href={"/play/" + code}>Continue as {team?.name}</a>
      </main>
    );
  const late =
    s.phase !== "IDLE" &&
    (s.phase !== "POUNCING" || (s.deadline !== null && now >= s.deadline));
  const status = busy
    ? "Sending…"
    : receipt
      ? "Pounce recorded"
      : result.qid === s.qid && result.text
        ? result.text
        : late
          ? "Too late"
          : "";
  return (
    <main className="narrow phone">
      <Brand />
      <small>
        ROOM {code} / {team?.name}
      </small>
      <h1>
        {phone.approved ? "Question " + s.question : "Waiting for approval"}
      </h1>
      {phone.approved && (
        <>
          <p>
            Round {s.round} · {phases[s.phase]}
          </p>
          <div className="bigtime">
            <Clock {...s} now={now} />
          </div>
          <button
            className="primary"
            disabled={
              busy ||
              !!receipt ||
              !team?.active ||
              late ||
              s.phase !== "POUNCING" ||
              s.deadline === null
            }
            onClick={async () => {
              const qid = s.qid;
              setBusy(true);
              try {
                await request(code, token, { op: "pounce", qid });
                setResult({ qid, text: "Pounce recorded" });
              } catch (e) {
                setResult({ qid, text: message(e) });
              } finally {
                setBusy(false);
                void refresh();
              }
            }}
          >
            Pounce
          </button>
        </>
      )}
      <p role="status">{status}</p>
      <p>{network}</p>
    </main>
  );
}
