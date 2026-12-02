-- Cloudflare D1 schema for HumanGate dataset collection
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  prompt TEXT NOT NULL,
  options_json TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS validations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL,
  answer TEXT NOT NULL,
  site TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_validations_task ON validations(task_id, answer);

-- Example starter rows (replace with your own OCR, language, or classification items)
INSERT OR IGNORE INTO tasks (id, prompt, options_json) VALUES
  ('ocr-001', 'Is this scanned word readable as "GACETA"?', '["Yes","No / Unclear"]'),
  ('ocr-002', 'Does "RESOLUCIÓN" look spelled correctly?', '["Yes","No"]'),
  ('lang-001', 'In French, does "Bonjour" mean "Hello"?', '["Yes","No"]');
