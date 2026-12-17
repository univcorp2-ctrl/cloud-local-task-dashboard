CREATE TABLE IF NOT EXISTS tcc_discussion_agents (
  id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, last_seen TEXT, last_reply TEXT
);
CREATE TABLE IF NOT EXISTS tcc_discussions (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, title TEXT NOT NULL, brief TEXT NOT NULL,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, stopped_at TEXT
);
CREATE INDEX IF NOT EXISTS tcc_discussion_task ON tcc_discussions(task_id, created_at DESC);
CREATE TABLE IF NOT EXISTS tcc_discussion_turns (
  discussion_id TEXT NOT NULL REFERENCES tcc_discussions(id), position INTEGER NOT NULL,
  agent TEXT NOT NULL, role TEXT NOT NULL, claim TEXT, claim_until TEXT, reply TEXT,
  replied_at TEXT, evidence_id TEXT, PRIMARY KEY(discussion_id,position)
);
CREATE INDEX IF NOT EXISTS tcc_discussion_agent_turn ON tcc_discussion_turns(agent, replied_at);
