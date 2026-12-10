-- Initiële D1 database voor Slimme Video-Schouw
CREATE TABLE IF NOT EXISTS inspections (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  address TEXT NOT NULL,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'nieuw',
  ai_checks_used INTEGER NOT NULL DEFAULT 0,
  video_key TEXT,
  video_mime TEXT,
  summary TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_inspections_token ON inspections(token);
CREATE INDEX IF NOT EXISTS idx_inspections_created ON inspections(created_at DESC);

CREATE TABLE IF NOT EXISTS checkpoints (
  id TEXT PRIMARY KEY,
  inspection_id TEXT NOT NULL,
  step_key TEXT NOT NULL,
  step_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  photo_key TEXT,
  ai_note TEXT,
  manual_override INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (inspection_id) REFERENCES inspections(id) ON DELETE CASCADE,
  UNIQUE(inspection_id, step_key)
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_inspection ON checkpoints(inspection_id, step_order);
