-- The thumbnails, made again when they are deleted. size: 0 grid, 1 preview. stamp: the item's when it was made. An
-- empty blob says that no decoder could read the file.

create table thumbnail (
    item_id integer not null,
    size integer not null,
    stamp integer not null,
    bytes blob not null,
    made_at integer not null,
    primary key (item_id, size)
);
