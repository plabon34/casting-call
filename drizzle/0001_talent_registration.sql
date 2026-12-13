CREATE TABLE talent_registration (
  talent_id TEXT PRIMARY KEY,
  details TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE talent_photos (
  talent_id TEXT NOT NULL,
  slot TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  image BLOB NOT NULL,
  PRIMARY KEY (talent_id, slot)
);
