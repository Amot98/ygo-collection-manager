-- The scan folder (« Dossier de numérisation », D22): a folder of photos, usually the camera
-- folder Windows mirrors from a linked phone, whose new photos are recognised and wait to be
-- added (`scan.rs`). Each photo is remembered by folder and file name, never read twice:
-- `BEFORE` for the photos already there when the folder was chosen (never read), `NEW` until it
-- is recognised, then `RECOGNIZED` or `FAILED`, and `SETTLED` once added or dismissed. Not
-- journaled: nothing here is a copy of the collection.
create table scan_folders (
  folder text primary key,
  since  text not null
);
create table scan_photos (
  folder           text not null,
  name             text not null,
  state            text not null check (state in ('BEFORE', 'NEW', 'RECOGNIZED', 'FAILED', 'SETTLED')),
  detected_at      text not null,
  recognition_json text,
  error_code       text,
  constraint pk_scan_photos primary key (folder, name)
);
create index idx_scan_photos_state on scan_photos (folder, state);
