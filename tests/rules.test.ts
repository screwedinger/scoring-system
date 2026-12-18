import { test } from "node:test";
import assert from "node:assert/strict";
import { fresh, act, expire, nextSeat, type Action } from "../src/game.ts";
import { csv } from "../src/exports.ts";
function play(...actions: Action[]) {
  return actions.reduce((g, a) => act(g, a, 100), fresh(10));
}
test("automatic splits update on add and removal, custom splits survive", () => {
  const g = play(
    { type: "start" },
    { type: "close" },
    ...[1, 2, 3].map((id) => ({ type: "bounce", id })),
  );
  assert.deepEqual(g.board.bounce, { 1: 3.3, 2: 3.3, 3: 3.3 });
  assert.throws(() => act(g, { type: "bounce", id: 4 }));
  const custom = act(g, { type: "points", id: 1, value: 7 });
  assert.deepEqual(act(custom, { type: "bounce", id: 3 }).board.bounce, {
    1: 7,
    2: 5,
  });
});
test("pounces exclude bounce, pending and incorrect are committed once", () => {
  const g = play(
    { type: "start" },
    { type: "pounce", id: 9 },
    { type: "pounce", id: 10 },
    { type: "close" },
  );
  assert.throws(() => act(g, { type: "bounce", id: 10 }));
  const review = act(act(g, { type: "bounce", id: 1 }), { type: "review" });
  assert.ok(review.board.teams.every((t) => t.score === 0));
  const end = act(act(review, { type: "grade", id: 9 }), { type: "commit" });
  assert.deepEqual(
    [
      end.board.teams[0].score,
      end.board.teams[8].score,
      end.board.teams[9].score,
    ],
    [10, -10, 15],
  );
  assert.throws(() => act(end, { type: "commit" }));
});
test("several undos remain possible after redos", () => {
  let g = play(
    ...Array.from({ length: 6 }, () => ({ type: "adjust", id: 1, value: 5 })),
  );
  for (const type of [
    "undo",
    "undo",
    "undo",
    "redo",
    "redo",
    "redo",
    ...Array(6).fill("undo"),
  ])
    g = act(g, { type });
  assert.equal(g.board.teams[0].score, 0);
  assert.equal(g.redo.length, 6);
});
test("inactive seats retain IDs and scores and both rotations skip them", () => {
  const g = play(
    { type: "adjust", id: 10, value: 5 },
    { type: "rename", id: 10, text: "Final seat" },
    { type: "count", value: 8 },
    { type: "count", value: 10 },
    { type: "round", value: 2 },
    { type: "active", id: 9 },
  );
  assert.equal(g.board.direct, 10);
  assert.equal(nextSeat(g.board), 8);
  assert.equal(g.board.teams[9].score, 5);
  assert.equal(nextSeat(act(g, { type: "round", value: 1 }).board), 2);
});
test("deadline is exclusive and pausing preserves remaining time", () => {
  const g = act(fresh(), { type: "start" }, 10);
  assert.equal(expire(g.board, 30009).phase, "POUNCING");
  assert.equal(expire(g.board, 30010).phase, "BOUNCING");
  assert.throws(() => act(g, { type: "pounce", id: 1 }, 30010));
  const paused = act(g, { type: "timer" }, 20);
  assert.equal(act(paused, { type: "timer" }, 100).board.deadline, 30090);
});
test("CSV escapes quotes, commas, multiline Unicode and records corrections", () => {
  const name = 'रंग, "A"#\nB';
  const g = play(
    { type: "rename", id: 1, text: name },
    { type: "start" },
    { type: "close" },
    { type: "bounce", id: 1 },
    { type: "review" },
    { type: "commit" },
    { type: "adjust", id: 1, value: 2, text: "ruling" },
  );
  assert.ok(csv(g).includes('"रंग, ""A""#\nB"'));
  assert.match(csv(g), /Correction/);
  assert.match(csv(g), /ruling/);
});
