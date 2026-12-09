ALTER TABLE reports ADD COLUMN source TEXT NOT NULL DEFAULT 'gps' CHECK (source IN ('gps', 'map'));
