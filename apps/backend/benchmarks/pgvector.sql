CREATE TABLE search_graphs (
  graph_id uuid PRIMARY KEY,
  revision uuid NOT NULL,
  model text NOT NULL
);

CREATE TABLE search_records (
  graph_id uuid REFERENCES search_graphs ON DELETE CASCADE,
  category text NOT NULL,
  id uuid NOT NULL,
  kinds text[] NOT NULL,
  evidence jsonb NOT NULL,
  embedding vector(384) NOT NULL,
  PRIMARY KEY (graph_id, category, id)
);
CREATE INDEX search_cosine ON search_records USING hnsw (embedding vector_cosine_ops);
