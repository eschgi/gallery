-- The library: the folders the user chose, every folder found below them, the items, the albums and the settings.
-- Times are milliseconds since 1970 in UTC unless their name says otherwise; relative paths are '/'-separated.

create table library_folder (
    id integer primary key,
    path text not null unique,
    added_at integer not null,
    watching integer not null default 1,
    -- 1 while the folder is not there (a disconnected drive): its items stay as they were.
    missing integer not null default 0
);

create table folder (
    id integer primary key,
    library_folder_id integer not null references library_folder (id) on delete cascade,
    -- The folder it is in; null for the library folder itself.
    parent_id integer,
    -- Below the library folder; '' for the library folder itself.
    relative_path text not null,
    name text not null,
    hidden_as_album integer not null default 0,
    unique (library_folder_id, relative_path)
);

create index folder_parent on folder (parent_id);

create table item (
    id integer primary key autoincrement,
    library_folder_id integer not null references library_folder (id) on delete cascade,
    folder_id integer not null references folder (id) on delete cascade,
    relative_path text not null,
    file_name text not null,
    -- The file name as Explorer sorts it: case and accents folded, numbers by their value (names.rs).
    name_key blob not null,
    -- 0 photo, 1 video.
    kind integer not null,
    -- JPEG, HEIC, MP4: by the content once read, by the extension before.
    format text not null,
    mime_type text not null,
    size_bytes integer not null,
    modified_at integer not null,
    added_at integer not null,
    -- 1 while the file is kept online only (OneDrive): listed by its name and dates, not read.
    offline integer not null default 0,
    -- Changes when the file changes: 1, 2, 3.
    stamp integer not null default 1,
    -- 0 not read yet, 1 read, 2 could not be read (read_error).
    read_state integer not null default 0,
    -- 1 while the file waits to be read, or read again.
    pending_read integer not null default 1,
    read_error text,
    -- As displayed: the orientation applied.
    width integer,
    height integer,
    -- Width / height x 1000 as displayed, from the metadata or else from the thumbnail.
    aspect_milli integer,
    -- The EXIF orientation (1 to 8) the core applies when it decodes the file itself.
    orientation integer not null default 1,
    duration_ms integer,
    -- The date taken (taken.rs). taken_local is the wall clock where it was taken, and taken_local_ms the same wall
    -- clock in milliseconds since 1970 read as if it were UTC: it orders the timeline and groups it into days without
    -- a zone.
    taken_local text not null,
    taken_local_ms integer not null,
    taken_offset_minutes integer,
    taken_utc integer not null,
    taken_day text not null,
    taken_source text not null,
    camera_make text,
    camera_model text,
    lens text,
    f_number real,
    exposure_time text,
    iso integer,
    focal_length_mm real,
    latitude real,
    longitude real,
    altitude_m real,
    -- 0 none yet, 1 made, 2 no decoder could read the file.
    thumbnail_state integer not null default 0,
    unique (library_folder_id, relative_path)
);

create index item_folder on item (folder_id, taken_local_ms);
create index item_taken on item (taken_local_ms, id);
create index item_modified on item (modified_at, id);
create index item_added on item (added_at, id);
create index item_name on item (name_key, id);
create index item_size on item (size_bytes, id);
-- The queues of the indexer: what waits to be read, the newest files first, and what waits for its thumbnail.
create index item_read_queue on item (modified_at) where pending_read = 1;
create index item_thumbnail_queue on item (taken_local_ms) where thumbnail_state = 0;

create table album (
    id integer primary key autoincrement,
    name text not null,
    cover_item_id integer references item (id) on delete set null,
    created_at integer not null,
    changed_at integer not null
);

create table album_item (
    album_id integer not null references album (id) on delete cascade,
    item_id integer not null references item (id) on delete cascade,
    added_at integer not null,
    primary key (album_id, item_id)
) without rowid;

create index album_item_item on album_item (item_id);

-- The settings as JSON values, by the names the UI knows them by (model.rs, Settings).
create table setting (
    key text primary key,
    value text not null
) without rowid;
