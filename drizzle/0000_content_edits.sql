CREATE TABLE content_edits (
  collection TEXT NOT NULL,
  item_id TEXT NOT NULL,
  fields TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY (collection, item_id)
);
