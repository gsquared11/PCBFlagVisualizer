-- Migration number: 0001
--
-- One row per reading. The scraper adds rows and the viewer reads them.
--
-- Never change the statements in this file once it has been applied to a shared
-- database. Change the schema with a new migration.

CREATE TABLE flag_data (
  -- One of the scraper's labels: Yellow Flag, Red Flag, Double Red Flag, Yellow
  -- Over Purple Flag or Red Over Purple Flag. Deliberately not an enumeration,
  -- so a new flag needs no schema change.
  flag_type TEXT NOT NULL
    CHECK (flag_type <> '' AND flag_type = trim(flag_type) AND length(flag_type) <= 255),

  -- UTC instant as fixed-width ISO 8601 with a Z suffix, for example
  -- 2025-03-09T08:00:00Z. Fixed width makes text order equal time order, and
  -- SQLite's date functions accept the format. The check round-trips the value
  -- through strftime, which rejects other layouts, offsets, fractions and
  -- impossible dates. (D1 refuses GLOB patterns this long.)
  date_time TEXT NOT NULL
    CHECK (date_time IS strftime('%Y-%m-%dT%H:%M:%SZ', date_time)),

  -- Ids record insertion order, not time order (2025-07-26 to 2025-08-17 was
  -- backfilled later, and some values were never used), so order by date_time.
  -- The viewer uses the highest id to notice added rows. New rows get
  -- max(id) + 1.
  id INTEGER PRIMARY KEY
);

-- One reading per instant: a retried scraper run for the same time adds nothing.
-- The index also serves ORDER BY date_time and date_time ranges. SQLite appends
-- the rowid (id) to every index entry, so ORDER BY date_time, id needs no sort.
CREATE UNIQUE INDEX flag_data_date_time ON flag_data (date_time);
