-- Migration number: 0001
--
-- PROVISIONAL. Inferred from the two applications, not from the database:
-- the scraper writes flag_type and date_time through the Azure SQL output
-- binding, and the viewer hides an "id" column in its raw table. Confirm the
-- column list, order, keys, types and duplicate handling against the owner's
-- inventory of dbo.flag_data before any production data is loaded. Correct the
-- schema with a new migration; never edit this file once it has been applied
-- to a shared database.
--
-- Column order matters: /api/table-data returns columns in this order, and the
-- frontend's raw table shows them in the same order.

CREATE TABLE flag_data (
  -- Assumed to be the Azure SQL identity key. Keep the source values during the
  -- data transfer so counts and rows can be reconciled one to one.
  id INTEGER PRIMARY KEY,

  -- One of the scraper's labels: Double Red Flag, Red Flag, Yellow Flag,
  -- Red Over Purple Flag, Yellow Over Purple Flag or No Flag. Deliberately not
  -- an enumeration, so an unrecognised upstream flag is still recorded.
  flag_type TEXT NOT NULL
    CHECK (flag_type <> '' AND flag_type = trim(flag_type)),

  -- UTC instant as fixed-width ISO 8601 with a Z suffix, for example
  -- 2025-03-09T08:00:00Z. Fixed width makes text order equal time order, and
  -- SQLite's date functions accept the format. Azure SQL stores naive values
  -- written by datetime.now() on a UTC host; the transfer appends the Z.
  -- The check round-trips the value through strftime, which rejects other
  -- layouts, offsets and impossible dates. (D1 refuses GLOB patterns this long.)
  date_time TEXT NOT NULL
    CHECK (date_time IS strftime('%Y-%m-%dT%H:%M:%SZ', date_time))
);

-- Serves ORDER BY date_time, id and date_time ranges. SQLite appends the rowid
-- (id) to every index entry, so ties are already ordered by id.
CREATE INDEX flag_data_date_time ON flag_data (date_time);
