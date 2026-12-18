import express from "express";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
function pounceDelta(status) {
	return status === "incorrect" ? -10 : 15;
}
function defaultBouncePoints(selectionNumber) {
	if (selectionNumber <= 1) return 10;
	if (selectionNumber === 2) return 5;
	return 3.3;
}
// src/game.ts
var signed = (n) => n >= 0 ? "+" + n : String(n);
var seat = (id) => ({
	id,
	name: "Team " + id,
	score: 0,
	active: true
});
function fresh(count = 8) {
	if (!Number.isInteger(count) || count < 2 || count > 10) throw Error("Choose 2–10 seats");
	return {
		board: {
			teams: Array.from({ length: count }, (_, i) => seat(i + 1)),
			round: 1,
			question: 1,
			qid: crypto.randomUUID(),
			direct: 1,
			phase: "IDLE",
			deadline: null,
			remaining: 3e4,
			pounces: {},
			bounce: {},
			overrides: [],
			history: [],
			reveal: false
		},
		undo: [],
		redo: [],
		activity: [],
		feedback: "",
		session: crypto.randomUUID(),
		createdAt: (/* @__PURE__ */ new Date()).toISOString(),
		details: {}
	};
}
function nextSeat(b) {
	const seats = b.teams, i = seats.findIndex((t) => t.id === b.direct), step = b.round === 2 ? -1 : 1;
	for (let n = 1; n <= seats.length; n++) {
		const t = seats[(i + step * n + seats.length) % seats.length];
		if (t.active) return t.id;
	}
	return b.direct;
}
function expire(b, now) {
	return b.phase === "POUNCING" && b.deadline !== null && now >= b.deadline ? {
		...b,
		phase: "BOUNCING",
		deadline: null,
		remaining: 0
	} : b;
}
function awards(b) {
	return b.teams.flatMap((t) => t.id in b.pounces ? [{
		team: t,
		kind: "Pounce",
		points: pounceDelta(b.pounces[t.id])
	}] : t.id in b.bounce ? [{
		team: t,
		kind: "Bounce",
		points: b.bounce[t.id]
	}] : []);
}
function requireState(ok, message) {
	if (!ok) throw Error(message);
}
function resetQuestion(b) {
	Object.assign(b, {
		qid: crypto.randomUUID(),
		phase: "IDLE",
		deadline: null,
		remaining: 3e4,
		pounces: {},
		bounce: {},
		overrides: []
	});
}
var add = (a, b) => Math.round((a + b) * 1e3) / 1e3;
function act(g, a, now = Date.now()) {
	const before = expire(g.board, now), b = structuredClone(before), t = b.teams.find((t) => t.id === a.id), v = a.value;
	const boundary = b.phase === "IDLE" || b.phase === "QUESTION_END";
	const tag = "R" + b.round + " Q" + b.question + " · ";
	let label, log = false;
	if (a.type === "undo" || a.type === "redo") {
		const undo = a.type === "undo", src = undo ? g.undo : g.redo, dst = undo ? g.redo : g.undo, frame = src.at(-1);
		requireState(frame, "Nothing to " + a.type);
		label = (undo ? "Undid " : "Redid ") + frame.label;
		return {
			...g,
			board: expire(frame.board, now),
			[undo ? "undo" : "redo"]: src.slice(0, -1),
			[undo ? "redo" : "undo"]: [...dst, {
				board: before,
				label: frame.label
			}].slice(-50),
			feedback: label,
			activity: [label, ...g.activity]
		};
	}
	if (a.type === "details") {
		const details = JSON.parse(a.text ?? "{}");
		return {
			...g,
			details: Object.fromEntries([
				"quizName",
				"organizer",
				"quizmaster",
				"venue",
				"notes"
			].map((k) => [k, String(details[k] ?? "").slice(0, 2e3)])),
			feedback: "Quiz details saved"
		};
	}
	switch (a.type) {
		case "count":
			requireState(boundary && v && Number.isInteger(v) && v >= 2 && v <= 10, "Change seats between questions");
			for (let i = b.teams.length + 1; i <= v; i++) b.teams.push(seat(i));
			b.teams.forEach((t, i) => t.active = i < v);
			if (!b.teams.find((t) => t.id === b.direct)?.active) b.direct = nextSeat(b);
			label = v + " active seats";
			log = true;
			break;
		case "rename":
			requireState(t && typeof a.text === "string" && a.text.trim() && a.text.length <= 100, "Enter a team name (1–100 characters)");
			label = t.name + " → " + a.text.trim();
			t.name = a.text.trim();
			log = true;
			break;
		case "active":
			requireState(t && boundary && (!t.active || b.teams.filter((t) => t.active).length > 2), "Keep at least two active teams. Change seats between questions.");
			t.active = !t.active;
			if (b.direct === t.id && !t.active) b.direct = nextSeat(b);
			label = t.name + (t.active ? " active" : " inactive");
			log = true;
			break;
		case "direct":
			requireState(t?.active && boundary, "Choose an active direct team between questions");
			b.direct = t.id;
			label = "Direct · " + t.name;
			log = true;
			break;
		case "round":
			requireState(boundary && (v === 1 || v === 2) && v !== b.round, "Choose the other round between questions");
			b.round = v;
			b.question = 1;
			b.direct = (v === 1 ? b.teams.find((t) => t.active) : b.teams.findLast((t) => t.active)).id;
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
			label = t.name + (b.pounces[t.id] ? " · pounce recorded" : " · pounce withdrawn");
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
			requireState(t?.active && b.phase === "BOUNCING" && !(t.id in b.pounces), "Ineligible for bounce");
			if (t.id in b.bounce) {
				delete b.bounce[t.id];
				b.overrides = b.overrides.filter((id) => id !== t.id);
			} else {
				requireState(Object.keys(b.bounce).length < 3, "Choose up to three teams");
				b.bounce[t.id] = 0;
			}
			for (const key of Object.keys(b.bounce)) if (!b.overrides.includes(+key)) b.bounce[+key] = defaultBouncePoints(Object.keys(b.bounce).length);
			label = t.name + " · bounce selection updated";
			break;
		case "points":
			requireState(t && t.id in b.bounce && b.phase === "BOUNCING" && Number.isFinite(v), "Choose a bounce team and finite amount");
			b.bounce[t.id] = v;
			if (!b.overrides.includes(t.id)) b.overrides.push(t.id);
			label = t.name + " · bounce " + signed(v);
			break;
		case "review":
			requireState(b.phase === "BOUNCING", "Bounce already confirmed");
			b.phase = "POUNCE_REVIEW";
			label = "Ready to commit";
			break;
		case "grade":
			requireState(t && t.id in b.pounces && b.phase === "POUNCE_REVIEW", "Choose a pouncing team");
			b.pounces[t.id] = b.pounces[t.id] === "incorrect" ? "correct" : "incorrect";
			label = t.name + " · " + b.pounces[t.id];
			break;
		case "commit": {
			requireState(b.phase === "POUNCE_REVIEW", "Question already committed or not ready");
			const record = {
				type: "question",
				id: b.qid,
				questionNumber: b.question,
				roundName: "Round " + b.round,
				direction: b.round === 1 ? "clockwise" : "anticlockwise",
				directTeamName: b.teams.find((t) => t.id === b.direct)?.name,
				bounceResult: [],
				pounceResults: [],
				timestamp: new Date(now).toISOString()
			};
			for (const { team, kind, points } of awards(b)) {
				team.score = add(team.score, points);
				const item = {
					teamId: team.id,
					teamName: team.name,
					points
				};
				if (kind === "Bounce") record.bounceResult.push(item);
				else record.pounceResults.push({
					...item,
					status: points < 0 ? "incorrect" : "correct"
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
			requireState(t && Number.isFinite(v) && v !== 0, "Enter a nonzero adjustment");
			const old = t.score;
			t.score = add(old, v);
			label = t.name + " · " + old + " → " + t.score + " · Manual " + signed(v) + (a.text ? " · " + a.text : "");
			const entry = b.history.find((e) => e.id === (a.target ?? b.qid));
			if (entry) entry.corrections = [...entry.corrections ?? [], label];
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
					results.push({
						teamName: team.name,
						points
					});
				}
			}
			requireState(results.length, "Enter at least one adjustment");
			label = a.text?.trim() || "Special round";
			b.history.unshift({
				type: "special_round",
				roundName: label,
				specialRoundResults: results,
				timestamp: new Date(now).toISOString()
			});
			log = true;
			break;
		}
		case "reveal":
			b.reveal = !b.reveal;
			label = b.reveal ? "Standings revealed" : "Standings hidden";
			break;
		default: throw Error("Unknown action");
	}
	label = tag + label;
	return {
		...g,
		board: b,
		undo: [...g.undo, {
			board: before,
			label
		}].slice(-50),
		redo: [],
		activity: log ? [label, ...g.activity] : g.activity,
		feedback: label
	};
}
// server/db.ts
var pool = new pg.Pool({
	max: 4,
	connectionTimeoutMillis: 8e3
});
function configure() {
	if (!process.env.DATABASE_URL) throw Error("Online rooms require DATABASE_URL");
	pool.options.connectionString = process.env.DATABASE_URL;
}
// server/api.ts
var hash = (s) => createHash("sha256").update(s).digest("hex");
var token = () => randomBytes(32).toString("hex");
var ApiError = class extends Error {
	status;
	constructor(status, message) {
		super(message);
		this.status = status;
	}
};
function check(ok, status, message) {
	if (!ok) throw new ApiError(status, message);
}
var api = express();
api.disable("x-powered-by");
api.use("/api", express.json({ limit: "512kb" }), (_req, res, next) => {
	res.set("Cache-Control", "no-store");
	next();
});
api.post("/api/rooms", async (req, res) => {
	configure();
	const code = randomBytes(4).toString("hex").toUpperCase(), host = token();
	const g = fresh(req.body.count ?? 8);
	await pool.query("INSERT INTO scorer_rooms(code,host_hash,game) VALUES($1,$2,$3)", [
		code,
		hash(host),
		g
	]);
	res.status(201).json({
		code,
		token: host
	});
});
api.all("/api/rooms/:code", async (req, res) => {
	configure();
	const db = await pool.connect();
	try {
		const code = req.params.code.toUpperCase(), secret = hash(req.headers.authorization?.replace(/^Bearer /, "") ?? "");
		const write = req.method === "POST";
		check(write || req.method === "GET", 405, "Unsupported method");
		await db.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
		const { rows: [room] } = await db.query("SELECT * FROM scorer_rooms WHERE code=$1" + (write ? " FOR UPDATE" : ""), [code]);
		check(room, 404, "Room not found");
		const now = Date.now(), g = room.game;
		g.board = expire(g.board, now);
		const b = g.board, host = room.host_hash === secret;
		const { rows: [phone] } = req.headers.authorization && !host ? await db.query("SELECT id,team,approved,replaced FROM scorer_devices WHERE room=$1 AND token_hash=$2", [code, secret]) : { rows: [] };
		let result, changed;
		if (!write) {
			if (host) {
				const { rows: devices } = await db.query("SELECT id,team,approved FROM scorer_devices WHERE room=$1 AND NOT replaced ORDER BY team,id", [code]);
				result = {
					game: g,
					revision: room.revision,
					devices,
					now
				};
			} else {
				const { rows: [receipt] } = phone?.approved ? await db.query("SELECT id,received_at FROM scorer_receipts WHERE room=$1 AND question=$2 AND team=$3", [
					code,
					b.qid,
					phone.team
				]) : { rows: [] };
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
						...b.reveal ? { score } : {}
					})),
					phone,
					receipt
				};
			}
		} else {
			const body = req.body || {};
			switch (body.op) {
				case "join": {
					check(b.teams.some((t) => t.id === body.team && t.active), 400, "Team unavailable");
					const key = token();
					await db.query("INSERT INTO scorer_devices(id,room,team,token_hash) VALUES($1,$2,$3,$4)", [
						crypto.randomUUID(),
						code,
						body.team,
						hash(key)
					]);
					result = { token: key };
					break;
				}
				case "pounce": {
					check(phone?.approved && b.teams.some((t) => t.id === phone.team && t.active), 403, "Phone needs approval");
					const prior = await db.query("SELECT id,received_at FROM scorer_receipts WHERE room=$1 AND question=$2 AND team=$3", [
						code,
						body.qid,
						phone.team
					]);
					if (prior.rows.length) {
						result = prior.rows[0];
						break;
					}
					check(body.qid === b.qid && b.phase === "POUNCING" && b.deadline !== null && now < b.deadline, 409, "Too late");
					const { rows: [receipt] } = await db.query("INSERT INTO scorer_receipts(room,question,team,received_at,id) VALUES($1,$2,$3,$4,$5) RETURNING id,received_at", [
						code,
						b.qid,
						phone.team,
						new Date(now),
						crypto.randomUUID()
					]);
					if (!b.pounces[phone.team]) changed = act(g, {
						type: "pounce",
						id: phone.team
					}, now);
					else changed = g;
					changed.undo = [];
					changed.redo = [];
					result = receipt;
					break;
				}
				default:
					check(host, 403, "Host credential required");
					if (body.op === "approve") {
						const { rows: [device] } = await db.query("SELECT team FROM scorer_devices WHERE room=$1 AND id=$2 AND NOT replaced", [code, body.device]);
						check(device, 404, "Device unavailable");
						await db.query("UPDATE scorer_devices SET approved=false,replaced=true WHERE room=$1 AND team=$2 AND approved AND id<>$3", [
							code,
							device.team,
							body.device
						]);
						await db.query("UPDATE scorer_devices SET approved=true WHERE id=$1", [body.device]);
						g.activity.unshift("Approved phone · Team " + device.team);
						changed = g;
					} else {
						if (body.op === "sync" && body.batch === room.last_sync) {
							result = { ok: true };
							break;
						}
						check(body.revision === room.revision, 409, "Room changed. Refresh and review before retrying.");
						if (body.op === "sync") {
							check((b.phase === "IDLE" || b.phase === "QUESTION_END") && Array.isArray(body.actions) && body.actions.length <= 5e3 && typeof body.batch === "string", 400, "Manual play starts between questions");
							changed = {
								...g,
								undo: [],
								redo: []
							};
							const questionIds = /* @__PURE__ */ new Map();
							for (const step of body.actions) {
								check(Number.isFinite(step.time), 400, "Invalid event time");
								const action = { ...step.action };
								if (action.target) action.target = questionIds.get(action.target) ?? action.target;
								changed = act(changed, action, step.time);
								if (step.qid) questionIds.set(step.qid, changed.board.qid);
							}
							check(changed.board.phase === "IDLE" || changed.board.phase === "QUESTION_END", 409, "Finish the manual question before syncing");
							await db.query("UPDATE scorer_rooms SET last_sync=$2 WHERE code=$1", [code, body.batch]);
						} else {
							check(body.op === "act", 400, "Unknown room operation");
							changed = act(g, body.action, now);
						}
					}
					result = { ok: true };
			}
		}
		if (changed) await db.query("UPDATE scorer_rooms SET game=$1,revision=revision+1 WHERE code=$2", [changed, code]);
		await db.query("COMMIT");
		res.json(result);
	} catch (e) {
		await db.query("ROLLBACK");
		throw e;
	} finally {
		db.release();
	}
});
api.use((err, _req, res, next) => {
	if (res.headersSent) return next(err);
	const dbError = "code" in err || err.message.includes("DATABASE_URL") || err.message.includes("timeout");
	res.status(err instanceof ApiError ? err.status : dbError ? 503 : 400).json({ error: dbError ? "Room database unavailable" : err.message });
});
export { api };
