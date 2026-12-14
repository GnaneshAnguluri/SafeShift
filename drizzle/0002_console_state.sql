CREATE TABLE console_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL,
  snapshot TEXT NOT NULL
);
