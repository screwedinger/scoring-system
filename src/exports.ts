import type { Game } from "./game";
export function csv(g: Game) {
  const rows: (string | number)[][] = [
    ["Round", "Question", "Direct", "Kind", "Team", "Points", "Note"],
  ];
  for (const e of [...g.board.history].reverse()) {
    const base = [e.roundName, e.questionNumber ?? "", e.directTeamName ?? ""];
    rows.push([...base, "Question", "", "", e.timestamp]);
    for (const r of e.bounceResult ?? [])
      rows.push([...base, "Bounce", r.teamName, r.points, ""]);
    for (const r of e.pounceResults ?? [])
      rows.push([...base, "Pounce", r.teamName, r.points, r.status]);
    for (const r of e.specialRoundResults ?? [])
      rows.push([...base, "Special", r.teamName, r.points, ""]);
    for (const note of e.corrections ?? [])
      rows.push([...base, "Correction", "", "", note]);
  }
  for (const t of g.board.teams)
    rows.push([
      "",
      "",
      "",
      "Final score",
      t.name,
      t.score,
      t.active ? "Active" : "Inactive",
    ]);
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(","),
      )
      .join("\r\n")
  );
}
export function archive(g: Game) {
  return {
    format: "scoring-system-session",
    formatVersion: 2,
    quiz: {
      ...g.details,
      name: g.details.quizName ?? "",
      startedAt: g.createdAt,
    },
    session: { id: g.session, createdAt: g.createdAt },
    teams: g.board.teams.map((t) => ({
      id: t.id,
      finalName: t.name,
      finalScore: t.score,
      active: t.active,
    })),
    scoringHistory: g.board.history,
    events: g.activity,
    exportedAt: new Date().toISOString(),
    state: g.board,
  };
}
export function download(g: Game, ext: "csv" | "json") {
  const blob = new Blob(
    [ext === "csv" ? csv(g) : JSON.stringify(archive(g), null, 2)],
    { type: ext === "csv" ? "text/csv;charset=utf-8" : "application/json" },
  );
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = "headrush-" + g.session.slice(0, 8) + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
