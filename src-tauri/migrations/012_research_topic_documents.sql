CREATE TABLE research_topic_documents (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL,
  title TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT '',
  document_date TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  file_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (topic_id) REFERENCES research_topics(id) ON DELETE CASCADE,
  UNIQUE (topic_id, sha256)
);

CREATE INDEX research_topic_documents_topic_date_idx
  ON research_topic_documents (topic_id, document_date DESC, created_at DESC);
