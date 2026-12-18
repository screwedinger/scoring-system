CREATE TABLE IF NOT EXISTS scorer_rooms (
 code text PRIMARY KEY,
 host_hash text NOT NULL,
 game jsonb NOT NULL,
 revision integer NOT NULL DEFAULT 0,
 last_sync uuid
);
CREATE TABLE IF NOT EXISTS scorer_devices (
 id uuid PRIMARY KEY, room text NOT NULL REFERENCES scorer_rooms(code),
 team integer NOT NULL, token_hash text NOT NULL, approved boolean NOT NULL DEFAULT false,
 replaced boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS scorer_one_phone ON scorer_devices(room,team) WHERE approved;
CREATE TABLE IF NOT EXISTS scorer_receipts (
 room text NOT NULL REFERENCES scorer_rooms(code), question uuid NOT NULL, team integer NOT NULL,
 received_at timestamptz NOT NULL, id uuid NOT NULL UNIQUE, PRIMARY KEY(room,question,team)
);
