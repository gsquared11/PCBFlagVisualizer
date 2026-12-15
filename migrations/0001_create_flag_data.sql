-- Migration number: 0001
--
-- D1 copy of Azure SQL dbo.flag_data, the only table, as confirmed by the
-- owner's inventory on 2026-12-15:
--
--   flag_type  varchar(255) NOT NULL
--   date_time  datetime     NOT NULL   UTC, whole seconds, no duplicates
--   id         int IDENTITY NOT NULL   clustered primary key
--
-- The columns keep Azure's order, because /api/table-data returns every column
-- in table order, as Azure's SELECT * did.
--
-- Never edit this file once it has been applied to a shared database; change
-- the schema with a new migration.

CREATE TABLE flag_data (
  -- One of the scraper's labels. Azure holds Yellow Flag, Red Flag, Double Red
  -- Flag, Yellow Over Purple Flag and Red Over Purple Flag; the scraper can
  -- also write No Flag. Deliberately not an enumeration, so an unrecognised
  -- upstream flag is still recorded.
  flag_type TEXT NOT NULL
    CHECK (flag_type <> '' AND flag_type = trim(flag_type) AND length(flag_type) <= 255),

  -- UTC instant as fixed-width ISO 8601 with a Z suffix, for example
  -- 2025-03-09T08:00:00Z. Fixed width makes text order equal time order, and
  -- SQLite's date functions accept the format. The transfer converts Azure's
  -- naive UTC datetime ('2025-03-09 08:00:00.000') by appending the Z.
  -- The check round-trips the value through strftime, which rejects other
  -- layouts, offsets, fractions and impossible dates. (D1 refuses GLOB patterns
  -- this long.)
  date_time TEXT NOT NULL
    CHECK (date_time IS strftime('%Y-%m-%dT%H:%M:%SZ', date_time)),

  -- Azure's identity values, kept on import. They record insertion order, not
  -- time order (2025-07-26 to 2025-08-17 was backfilled later, and some values
  -- were never used), so order by date_time and use id only as a cursor.
  -- New rows get max(id) + 1.
  id INTEGER PRIMARY KEY
);

-- One reading per instant: Azure has no duplicates, and a retried scraper run
-- that writes the same time fails instead of adding a second row. The index
-- also serves ORDER BY date_time and date_time ranges. SQLite appends the
-- rowid (id) to every index entry, so ORDER BY date_time, id needs no sort.
CREATE UNIQUE INDEX flag_data_date_time ON flag_data (date_time);
