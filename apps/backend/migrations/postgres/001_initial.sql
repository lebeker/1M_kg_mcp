CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE users (user_id uuid PRIMARY KEY);
CREATE TABLE widgets (
  widget_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users,
  name text NOT NULL,
  code text NOT NULL,
  inputs jsonb NOT NULL,
  dependencies jsonb NOT NULL
);
CREATE INDEX private_widgets ON widgets(owner_id);
