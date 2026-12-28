CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE users (user_id uuid PRIMARY KEY);
CREATE TABLE graphs (
  graph_id uuid PRIMARY KEY,
  state text NOT NULL CHECK (state IN ('pending','active')),
  creation_hash text NOT NULL
);
CREATE TABLE graph_members (
  graph_id uuid REFERENCES graphs ON DELETE CASCADE,
  user_id uuid REFERENCES users,
  role text NOT NULL CHECK (role IN ('owner','editor','viewer')),
  PRIMARY KEY (graph_id,user_id)
);
CREATE UNIQUE INDEX graph_owner ON graph_members(graph_id) WHERE role='owner';
CREATE INDEX memberships ON graph_members(user_id, graph_id);
CREATE TABLE widgets (
  widget_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users,
  name text NOT NULL,
  code text NOT NULL,
  inputs jsonb NOT NULL,
  dependencies jsonb NOT NULL
);
CREATE INDEX private_widgets ON widgets(owner_id);
