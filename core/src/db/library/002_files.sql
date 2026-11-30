-- Every other file in the library folders, which is no photo or video: documents, audio, archives and the rest. The
-- scan finds them beside the items; nothing is read from them but what the folder tells: the name, the size, the dates.

create table file (
    id integer primary key autoincrement,
    library_folder_id integer not null references library_folder (id) on delete cascade,
    folder_id integer not null references folder (id) on delete cascade,
    relative_path text not null,
    file_name text not null,
    -- The file name as Explorer sorts it (names.rs).
    name_key blob not null,
    -- What it is by its extension, as FileKind is named in JSON: pdf, document, spreadsheet, presentation, audio,
    -- archive, program, other.
    kind text not null,
    size_bytes integer not null,
    modified_at integer not null,
    added_at integer not null,
    -- 1 while the file is kept online only (OneDrive).
    offline integer not null default 0,
    -- Changes when the file changes, so that its thumbnail is asked for again.
    stamp integer not null default 1,
    unique (library_folder_id, relative_path)
);

create index file_folder on file (folder_id, modified_at);
create index file_modified on file (modified_at, id);
create index file_added on file (added_at, id);
create index file_name_key on file (name_key, id);
create index file_size on file (size_bytes, id);

-- The files folder, which a page of its own listed until now, becomes a library folder once, at the next start
-- (Library::start): this marks that it is still to do.
insert or replace into setting (key, value) values ('addFilesFolder', 'true');
