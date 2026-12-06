-- The fields an UPDATE or BULK_UPDATE changed, comma-separated (`price,comment`), computed when the
-- change is recorded so the history dialog does not decode every snapshot to say it.
alter table collection_changes add column fields text;
