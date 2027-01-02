CREATE TABLE templates (
  template_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users,
  declaration jsonb NOT NULL,
  code text NOT NULL,
  dependencies jsonb NOT NULL,
  widgets jsonb NOT NULL
);
CREATE INDEX private_templates ON templates(owner_id);
