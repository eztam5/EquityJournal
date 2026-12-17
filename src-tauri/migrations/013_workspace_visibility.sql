ALTER TABLE watchlists ADD COLUMN visibility TEXT NOT NULL DEFAULT 'both'
  CHECK (visibility IN ('research', 'portfolio', 'both'));

ALTER TABLE taxonomies ADD COLUMN visibility TEXT NOT NULL DEFAULT 'both'
  CHECK (visibility IN ('research', 'portfolio', 'both'));
