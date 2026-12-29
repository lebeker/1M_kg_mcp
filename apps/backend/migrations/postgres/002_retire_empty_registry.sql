-- Only the earlier M3 preview created these tables. Never discard existing graphs.
DO $$
BEGIN
  IF EXISTS (SELECT FROM migrations WHERE name = 'dgraph/001_initial.dql')
    AND to_regclass('public.graphs') IS NOT NULL AND to_regclass('public.graph_members') IS NOT NULL THEN
    LOCK TABLE graphs, graph_members IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT FROM graphs) OR EXISTS (SELECT FROM graph_members) THEN
      RAISE EXCEPTION 'Existing M3 preview graphs require conversion before this migration';
    END IF;
    DROP TABLE graph_members, graphs;
  END IF;
END $$;
