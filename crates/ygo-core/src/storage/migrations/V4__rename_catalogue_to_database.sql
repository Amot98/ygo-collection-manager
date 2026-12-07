-- The card catalogue is now called the Database, in the interface and in the core's API: the table
-- recording complete imports and the stored vocabulary follow. Saved filters' scopes are renamed
-- with it (MINE → COLLECTION, CATALOGUE → DATABASE).
alter table catalogue_imports rename to database_imports;
update database_imports set source = 'DATABASE' where source = 'CATALOGUE';
update saved_filters set scope = 'COLLECTION' where scope = 'MINE';
update saved_filters set scope = 'DATABASE' where scope = 'CATALOGUE';
