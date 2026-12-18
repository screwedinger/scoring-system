import { create } from "zustand";
import { act, fresh, type Action, type Board, type Game } from "./game";
import type { QuizStateSnapshot, QuizSession } from "./types";
export const storageKey = "headrush-scorer-v2";
type Legacy = QuizStateSnapshot & {
  session: QuizSession;
  undoStack: QuizStateSnapshot[];
  redoStack: QuizStateSnapshot[];
};
function migrateBoard(s: QuizStateSnapshot): Board {
  const b = fresh(s.teams.length).board;
  b.teams = s.teams.map((t) => ({ ...t, active: true }));
  Object.assign(b, {
    round: s.roundNumber,
    question: s.questionNumber,
    direct: s.teams[s.directTeamIndex]?.id ?? s.teams[0].id,
    phase: s.phase,
    remaining: s.timerSeconds * 1000,
    deadline: s.isTimerRunning ? Date.now() + s.timerSeconds * 1000 : null,
    pounces: s.pounces,
    bounce: s.bounceCustomPoints,
    overrides: Object.keys(s.bounceCustomPoints).map(Number),
    history: s.historyLog.map((e) => ({ ...e, id: crypto.randomUUID() })),
  });
  if (s.phase === "QUESTION_END" && b.history[0]?.type === "question")
    b.qid = b.history[0].id!;
  // Old review screens already credited bounce points. Re-stage them once.
  if (s.phase === "POUNCE_REVIEW")
    for (const t of b.teams) t.score -= b.bounce[t.id] ?? 0;
  return b;
}
export function migrate(s: Legacy): Game {
  const g = fresh(s.teams.length);
  return {
    ...g,
    board: migrateBoard(s),
    createdAt: s.session?.createdAt ?? g.createdAt,
    session: s.session?.id ?? g.session,
    activity: (s.events ?? []).map((e) => e.label),
    undo: (s.undoStack ?? []).map((v, i) => ({
      board: migrateBoard(v),
      label:
        s.undoStack[i + 1]?.events[0]?.label ??
        s.events[0]?.label ??
        "Saved change",
    })),
    redo: (s.redoStack ?? []).map((v) => ({
      board: migrateBoard(v),
      label: v.events[0]?.label ?? "Saved change",
    })),
  };
}
function load(): Game {
  const saved = localStorage.getItem(storageKey);
  if (saved) return JSON.parse(saved);
  const legacy = localStorage.getItem("quiz-master-storage");
  if (!legacy) return fresh();
  const g = migrate(JSON.parse(legacy).state);
  g.details = JSON.parse(
    localStorage.getItem("quiz-session-details") ??
      localStorage.getItem("quiz-session-metadata:" + g.session) ??
      "{}",
  );
  localStorage.setItem(storageKey, JSON.stringify(g));
  return g;
}
export const useOffline = create<{
  game: Game;
  save: (g: Game) => void;
  dispatch: (a: Action) => void;
}>((set, get) => ({
  game: load(),
  save: (game) => {
    localStorage.setItem(storageKey, JSON.stringify(game));
    set({ game });
  },
  dispatch: (a) => get().save(act(get().game, a)),
}));
window.addEventListener("storage", (e) => {
  if (e.key === storageKey && e.newValue)
    useOffline.setState({ game: JSON.parse(e.newValue) });
});
