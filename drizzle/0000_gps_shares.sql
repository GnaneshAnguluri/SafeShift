CREATE TABLE gps_shares (
  id TEXT PRIMARY KEY,
  doctor_hash TEXT NOT NULL,
  guard_hash TEXT NOT NULL,
  control_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  lat REAL,
  lng REAL,
  accuracy REAL,
  captured_at INTEGER,
  received_at INTEGER
);
