import express from "express";
import { randomBytes, createHash } from "node:crypto";
import { act, expire, fresh, type Game, type Action } from "../src/game.js";
import { configure, pool } from "./db.js";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("hex");
class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function check(ok: unknown, status: number, message: string): asserts ok {
  if (!ok) throw new ApiError(status, message);
}
export const api = express();
api.disable("x-powered-by");
api.use("/api", express.json({ limit: "512kb" }), (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
api.post("/api/rooms", async (req, res) => {
  configure();
  const code = randomBytes(4).toString("hex").toUpperCase(),
    host = token();
  const g = fresh(req.body.count ?? 8);
  await pool.query(
    "INSERT INTO scorer_rooms(code,host_hash,game) VALUES($1,$2,$3)",
    [code, hash(host), g],
  );
  res.status(201).json({ code, token: host });
});
api.all("/api/rooms/:code", async (req, res) => {
  configure();
  const db = await pool.connect();
  try {
    const code = req.params.code.toUpperCase(),
      secret = hash(req.headers.authorization?.replace(/^Bearer /, "") ?? "");
    const write = req.method === "POST";
    check(write || req.method === "GET", 405, "Unsupported method");
    await db.query(
      write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    const {
      rows: [room],
    } = await db.query(
      "SELECT * FROM scorer_rooms WHERE code=$1" + (write ? " FOR UPDATE" : ""),
      [code],
    );
    check(room, 404, "Room not found");
    const now = Date.now(),
      g: Game = room.game;
    g.board = expire(g.board, now);
    const b = g.board,
      host = room.host_hash === secret;
    const {
      rows: [phone],
    } =
      req.headers.authorization && !host
        ? await db.query(
            "SELECT id,team,approved,replaced FROM scorer_devices WHERE room=$1 AND token_hash=$2",
            [code, secret],
          )
        : { rows: [] };
    let result: unknown, changed: Game | undefined;
    if (!write) {
      if (host) {
        const { rows: devices } = await db.query(
          "SELECT id,team,approved FROM scorer_devices WHERE room=$1 AND NOT replaced ORDER BY team,id",
          [code],
        );
        result = { game: g, revision: room.revision, devices, now };
      } else {
        const {
          rows: [receipt],
        } = phone?.approved
          ? await db.query(
              "SELECT id,received_at FROM scorer_receipts WHERE room=$1 AND question=$2 AND team=$3",
              [code, b.qid, phone.team],
            )
          : { rows: [] };
        result = {
          now,
          round: b.round,
          question: b.question,
          qid: b.qid,
          phase: b.phase,
          direct: b.teams.find((t) => t.id === b.direct)?.name,
          deadline: b.deadline,
          remaining: b.remaining,
          teams: b.teams.map(({ id, name, active, score }) => ({
            id,
            name,
            active,
            ...(b.reveal ? { score } : {}),
          })),
          phone,
          receipt,
        };
      }
    } else {
      const body = req.body || {};
      switch (body.op) {
        case "join": {
          check(
            b.teams.some((t) => t.id === body.team && t.active),
            400,
            "Team unavailable",
          );
          const key = token();
          await db.query(
            "INSERT INTO scorer_devices(id,room,team,token_hash) VALUES($1,$2,$3,$4)",
            [crypto.randomUUID(), code, body.team, hash(key)],
          );
          result = { token: key };
          break;
        }
        case "pounce": {
          check(
            phone?.approved &&
              b.teams.some((t) => t.id === phone.team && t.active),
            403,
            "Phone needs approval",
          );
          const prior = await db.query(
            "SELECT id,received_at FROM scorer_receipts WHERE room=$1 AND question=$2 AND team=$3",
            [code, body.qid, phone.team],
          );
          if (prior.rows.length) {
            result = prior.rows[0];
            break;
          }
          check(
            body.qid === b.qid &&
              b.phase === "POUNCING" &&
              b.deadline !== null &&
              now < b.deadline,
            409,
            "Too late",
          );
          const {
            rows: [receipt],
          } = await db.query(
            "INSERT INTO scorer_receipts(room,question,team,received_at,id) VALUES($1,$2,$3,$4,$5) RETURNING id,received_at",
            [code, b.qid, phone.team, new Date(now), crypto.randomUUID()],
          );
          if (!b.pounces[phone.team])
            changed = act(g, { type: "pounce", id: phone.team }, now);
          else changed = g;
          // A host undo must never revoke a phone receipt.
          changed.undo = [];
          changed.redo = [];
          result = receipt;
          break;
        }
        default: {
          check(host, 403, "Host credential required");
          if (body.op === "approve") {
            const {
              rows: [device],
            } = await db.query(
              "SELECT team FROM scorer_devices WHERE room=$1 AND id=$2 AND NOT replaced",
              [code, body.device],
            );
            check(device, 404, "Device unavailable");
            await db.query(
              "UPDATE scorer_devices SET approved=false,replaced=true WHERE room=$1 AND team=$2 AND approved AND id<>$3",
              [code, device.team, body.device],
            );
            await db.query(
              "UPDATE scorer_devices SET approved=true WHERE id=$1",
              [body.device],
            );
            g.activity.unshift("Approved phone · Team " + device.team);
            changed = g;
          } else {
            if (body.op === "sync" && body.batch === room.last_sync) {
              result = { ok: true };
              break;
            }
            check(
              body.revision === room.revision,
              409,
              "Room changed. Refresh and review before retrying.",
            );
            if (body.op === "sync") {
              check(
                (b.phase === "IDLE" || b.phase === "QUESTION_END") &&
                  Array.isArray(body.actions) &&
                  body.actions.length <= 5000 &&
                  typeof body.batch === "string",
                400,
                "Manual play starts between questions",
              );
              changed = { ...g, undo: [], redo: [] };
              const questionIds = new Map<string, string>();
              for (const step of body.actions) {
                check(Number.isFinite(step.time), 400, "Invalid event time");
                const action = { ...step.action };
                if (action.target)
                  action.target =
                    questionIds.get(action.target) ?? action.target;
                changed = act(changed, action, step.time);
                if (step.qid) questionIds.set(step.qid, changed.board.qid);
              }
              check(
                changed.board.phase === "IDLE" ||
                  changed.board.phase === "QUESTION_END",
                409,
                "Finish the manual question before syncing",
              );
              await db.query(
                "UPDATE scorer_rooms SET last_sync=$2 WHERE code=$1",
                [code, body.batch],
              );
            } else {
              check(body.op === "act", 400, "Unknown room operation");
              changed = act(g, body.action as Action, now);
            }
          }
          result = { ok: true };
          break;
        }
      }
    }
    if (changed)
      await db.query(
        "UPDATE scorer_rooms SET game=$1,revision=revision+1 WHERE code=$2",
        [changed, code],
      );
    await db.query("COMMIT");
    res.json(result);
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
});
api.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) return next(err);
    const dbError =
      "code" in err ||
      err.message.includes("DATABASE_URL") ||
      err.message.includes("timeout");
    res
      .status(err instanceof ApiError ? err.status : dbError ? 503 : 400)
      .json({ error: dbError ? "Room database unavailable" : err.message });
  },
);
