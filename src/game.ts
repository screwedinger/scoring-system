import { defaultBouncePoints, pounceDelta } from "./scoreEngine.js";
import type { PounceStatus, QuestionHistoryEntry } from "./types.js";

export type Seat = { id: number; name: string; score: number; active: boolean };
export type Phase =
  "IDLE" | "POUNCING" | "BOUNCING" | "POUNCE_REVIEW" | "QUESTION_END";
export type Entry = QuestionHistoryEntry & {
  id?: string;
  corrections?: string[];
};
export type Board = {
  teams: Seat[];
  round: number;
  question: number;
  qid: string;
  direct: number;
  phase: Phase;
  deadline: number | null;
  remaining: number;
  pounces: Record<number, PounceStatus>;
  bounce: Record<number, number>;
  overrides: number[];
  history: Entry[];
  reveal: boolean;
};
export type Frame = { board: Board; label: string };
export type Game = {
  board: Board;
  undo: Frame[];
  redo: Frame[];
  activity: string[];
  feedback: string;
  session: string;
  createdAt: string;
  details: Record<string, string>;
};
export type Action = {
  type: string;
  id?: number;
  value?: number;
  text?: string;
  target?: string;
  amounts?: Record<number, number>;
};
export const signed = (n: number) => (n >= 0 ? "+" + n : String(n));
const seat = (id: number): Seat => ({
  id,
  name: "Team " + id,
  score: 0,
  active: true,
});
export function fresh(count = 8): Game {
  if (!Number.isInteger(count) || count < 2 || count > 10)
    throw Error("Choose 2–10 seats");
  return {
    board: {
      teams: Array.from({ length: count }, (_, i) => seat(i + 1)),
      round: 1,
      question: 1,
      qid: crypto.randomUUID(),
      direct: 1,
      phase: "IDLE",
      deadline: null,
      remaining: 30000,
      pounces: {},
      bounce: {},
      overrides: [],
      history: [],
      reveal: false,
    },
    undo: [],
    redo: [],
    activity: [],
    feedback: "",
    session: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    details: {},
  };
}
export function nextSeat(b: Board) {
  const seats = b.teams,
    i = seats.findIndex((t) => t.id === b.direct),
    step = b.round === 2 ? -1 : 1;
  for (let n = 1; n <= seats.length; n++) {
    const t = seats[(i + step * n + seats.length) % seats.length];
    if (t.active) return t.id;
  }
  return b.direct;
}
export function expire(b: Board, now: number): Board {
  return b.phase === "POUNCING" && b.deadline !== null && now >= b.deadline
    ? { ...b, phase: "BOUNCING", deadline: null, remaining: 0 }
    : b;
}
export function awards(b: Board) {
  return b.teams.flatMap((t) =>
    t.id in b.pounces
      ? [{ team: t, kind: "Pounce", points: pounceDelta(b.pounces[t.id]) }]
      : t.id in b.bounce
        ? [{ team: t, kind: "Bounce", points: b.bounce[t.id] }]
        : [],
  );
}
function requireState(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
function resetQuestion(b: Board) {
  Object.assign(b, {
    qid: crypto.randomUUID(),
    phase: "IDLE",
    deadline: null,
    remaining: 30000,
    pounces: {},
    bounce: {},
    overrides: [],
  });
}
const add = (a: number, b: number) => Math.round((a + b) * 1000) / 1000;
export function act(g: Game, a: Action, now = Date.now()): Game {
  const before = expire(g.board, now),
    b = structuredClone(before),
    t = b.teams.find((t) => t.id === a.id),
    v = a.value;
  const boundary = b.phase === "IDLE" || b.phase === "QUESTION_END";
  const tag = "R" + b.round + " Q" + b.question + " · ";
  let label: string,
    log = false;
  if (a.type === "undo" || a.type === "redo") {
    const undo = a.type === "undo",
      src = undo ? g.undo : g.redo,
      dst = undo ? g.redo : g.undo,
      frame = src.at(-1);
    requireState(frame, "Nothing to " + a.type);
    label = (undo ? "Undid " : "Redid ") + frame.label;
    return {
      ...g,
      board: expire(frame.board, now),
      [undo ? "undo" : "redo"]: src.slice(0, -1),
      [undo ? "redo" : "undo"]: [
        ...dst,
        { board: before, label: frame.label },
      ].slice(-50),
      feedback: label,
      activity: [label, ...g.activity],
    };
  }
  if (a.type === "details") {
    const details = JSON.parse(a.text ?? "{}");
    return {
      ...g,
      details: Object.fromEntries(
        ["quizName", "organizer", "quizmaster", "venue", "notes"].map((k) => [
          k,
          String(details[k] ?? "").slice(0, 2000),
        ]),
      ),
      feedback: "Quiz details saved",
    };
  }
  switch (a.type) {
    case "count": {
      requireState(
        boundary && v && Number.isInteger(v) && v >= 2 && v <= 10,
        "Change seats between questions",
      );
      for (let i = b.teams.length + 1; i <= v; i++) b.teams.push(seat(i));
      b.teams.forEach((t, i) => (t.active = i < v));
      if (!b.teams.find((t) => t.id === b.direct)?.active)
        b.direct = nextSeat(b);
      label = v + " active seats";
      log = true;
      break;
    }
    case "rename":
      requireState(
        t &&
          typeof a.text === "string" &&
          a.text.trim() &&
          a.text.length <= 100,
        "Enter a team name (1–100 characters)",
      );
      label = t.name + " → " + a.text.trim();
      t.name = a.text.trim();
      log = true;
      break;
    case "active":
      requireState(
        t &&
          boundary &&
          (!t.active || b.teams.filter((t) => t.active).length > 2),
        "Keep at least two active teams. Change seats between questions.",
      );
      t.active = !t.active;
      if (b.direct === t.id && !t.active) b.direct = nextSeat(b);
      label = t.name + (t.active ? " active" : " inactive");
      log = true;
      break;
    case "direct":
      requireState(
        t?.active && boundary,
        "Choose an active direct team between questions",
      );
      b.direct = t.id;
      label = "Direct · " + t.name;
      log = true;
      break;
    case "round":
      requireState(
        boundary && (v === 1 || v === 2) && v !== b.round,
        "Choose the other round between questions",
      );
      b.round = v;
      b.question = 1;
      b.direct = (
        v === 1
          ? b.teams.find((t) => t.active)
          : b.teams.findLast((t) => t.active)
      )!.id;
      resetQuestion(b);
      label = "Round " + v;
      break;
    case "start":
      requireState(b.phase === "IDLE", "Question already started");
      b.phase = "POUNCING";
      b.deadline = now + b.remaining;
      b.reveal = false;
      label = "Opened pounces";
      break;
    case "timer":
      requireState(b.phase === "POUNCING", "Pounce window closed");
      if (b.deadline) {
        b.remaining = b.deadline - now;
        b.deadline = null;
        label = "Paused timer";
      } else {
        b.deadline = now + b.remaining;
        label = "Resumed timer";
      }
      break;
    case "pounce":
      requireState(t?.active && b.phase === "POUNCING", "Pounce window closed");
      if (b.pounces[t.id]) delete b.pounces[t.id];
      else b.pounces[t.id] = "pending";
      label =
        t.name +
        (b.pounces[t.id] ? " · pounce recorded" : " · pounce withdrawn");
      log = true;
      break;
    case "close":
      requireState(b.phase === "POUNCING", "Pounce window closed");
      b.phase = "BOUNCING";
      b.deadline = null;
      b.remaining = 0;
      label = "Closed pounces";
      break;
    case "bounce":
      requireState(
        t?.active && b.phase === "BOUNCING" && !(t.id in b.pounces),
        "Ineligible for bounce",
      );
      if (t.id in b.bounce) {
        delete b.bounce[t.id];
        b.overrides = b.overrides.filter((id) => id !== t.id);
      } else {
        requireState(
          Object.keys(b.bounce).length < 3,
          "Choose up to three teams",
        );
        b.bounce[t.id] = 0;
      }
      for (const key of Object.keys(b.bounce)) {
        if (!b.overrides.includes(+key))
          b.bounce[+key] = defaultBouncePoints(Object.keys(b.bounce).length);
      }
      label = t.name + " · bounce selection updated";
      break;
    case "points":
      requireState(
        t && t.id in b.bounce && b.phase === "BOUNCING" && Number.isFinite(v),
        "Choose a bounce team and finite amount",
      );
      b.bounce[t.id] = v!;
      if (!b.overrides.includes(t.id)) b.overrides.push(t.id);
      label = t.name + " · bounce " + signed(v!);
      break;
    case "review":
      requireState(b.phase === "BOUNCING", "Bounce already confirmed");
      b.phase = "POUNCE_REVIEW";
      label = "Ready to commit";
      break;
    case "grade":
      requireState(
        t && t.id in b.pounces && b.phase === "POUNCE_REVIEW",
        "Choose a pouncing team",
      );
      b.pounces[t.id] =
        b.pounces[t.id] === "incorrect" ? "correct" : "incorrect";
      label = t.name + " · " + b.pounces[t.id];
      break;
    case "commit": {
      requireState(
        b.phase === "POUNCE_REVIEW",
        "Question already committed or not ready",
      );
      const record: Entry = {
        type: "question",
        id: b.qid,
        questionNumber: b.question,
        roundName: "Round " + b.round,
        direction: b.round === 1 ? "clockwise" : "anticlockwise",
        directTeamName: b.teams.find((t) => t.id === b.direct)?.name,
        bounceResult: [],
        pounceResults: [],
        timestamp: new Date(now).toISOString(),
      };
      for (const { team, kind, points } of awards(b)) {
        team.score = add(team.score, points);
        const item = { teamId: team.id, teamName: team.name, points };
        if (kind === "Bounce") record.bounceResult!.push(item);
        else
          record.pounceResults!.push({
            ...item,
            status: points < 0 ? "incorrect" : "correct",
          });
      }
      b.history.unshift(record);
      b.phase = "QUESTION_END";
      label = "Committed question";
      break;
    }
    case "next":
      requireState(b.phase === "QUESTION_END", "Finish this question first");
      b.direct = nextSeat(b);
      b.question++;
      resetQuestion(b);
      label = "Advanced to Q" + b.question;
      break;
    case "adjust": {
      requireState(
        t && Number.isFinite(v) && v !== 0,
        "Enter a nonzero adjustment",
      );
      const old = t.score;
      t.score = add(old, v!);
      label =
        t.name +
        " · " +
        old +
        " → " +
        t.score +
        " · Manual " +
        signed(v!) +
        (a.text ? " · " + a.text : "");
      const entry = b.history.find((e) => e.id === (a.target ?? b.qid));
      if (entry) entry.corrections = [...(entry.corrections ?? []), label];
      log = true;
      break;
    }
    case "special": {
      const results = [];
      for (const team of b.teams) {
        const points = a.amounts?.[team.id];
        if (points) {
          requireState(Number.isFinite(points), "Invalid points");
          team.score = add(team.score, points);
          results.push({ teamName: team.name, points });
        }
      }
      requireState(results.length, "Enter at least one adjustment");
      label = a.text?.trim() || "Special round";
      b.history.unshift({
        type: "special_round",
        roundName: label,
        specialRoundResults: results,
        timestamp: new Date(now).toISOString(),
      });
      log = true;
      break;
    }
    case "reveal":
      b.reveal = !b.reveal;
      label = b.reveal ? "Standings revealed" : "Standings hidden";
      break;
    default:
      throw Error("Unknown action");
  }
  label = tag + label;
  return {
    ...g,
    board: b,
    undo: [...g.undo, { board: before, label }].slice(-50),
    redo: [],
    activity: log ? [label, ...g.activity] : g.activity,
    feedback: label,
  };
}
