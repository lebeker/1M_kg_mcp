-- Only retire the cache on installations that ran the original M5 migration.
-- Leave any shared vector extension and other consumers alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM migrations WHERE name = 'postgres/002_search.sql') THEN
    DROP TABLE IF EXISTS search_records;
    DROP TABLE IF EXISTS search_graphs;
  END IF;
END $$;
