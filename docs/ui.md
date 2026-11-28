# The UI

What Gallery shows and how it behaves, as decided from the mockups. The mockups are on a Design canvas,
[Gallery app mockups](https://claude.ai/artifact/TCgcnp7jcrReMvxND62YEh), private to its owner; the timeline plays as a
prototype ([play it](https://claude.ai/artifact/TCgcnp7jcrReMvxND62YEh#play-Main)). Mockups are drafts and stay out of
the repository; what was decided is written down here.

## Screens

- **Timeline**, the home page. Months with their days, newest first; each day a heading (*Saturday, 28 November · 9
  items*) and its items in justified rows. The top bar has the title and the count, *Show* (All | Photos | Videos), the
  sort and the thumbnail size; a year scrubber runs down the right edge. A video shows its length on its thumbnail.
- **Sidebar**: *Search albums* (Ctrl K), Timeline, Albums, the recent albums, the library's state (*Indexing · 12,480 of
  18,207 items*, the folder being read and a pause button, or *Up to date*), Settings.
- **Searching albums**: typing in *Search albums* lists the albums whose name, folder or dates match, those matched by
  name first, the match marked, with *Show all* to the Albums page; on the Albums page it filters the page itself.
- **A selection** turns the top bar into the selection's: ✕, *9 selected · from Saturday, 28 November*, then *Add to
  album*, *Copy to…*, *Show in Explorer* and *Move to the Recycle Bin*. *Add to album* opens a popover: *Find or name an
  album*, then *New album* (named after the day when one day is selected, or after what was typed), then the user's own
  albums, the most recently changed first. Albums from folders are not offered: they follow their folder, and *Copy to…*
  puts items into one. Adding confirms in a toast with *Open album*.
- **Sort and show**: Date taken (from the item's own data), Date modified, Date added, Name, File size; Newest first or
  Oldest first. The dates group the timeline into days; name and size show one grid.
- **Viewer**, always on black. The top bar has the way back, the file name, the date and the item's place in its day
  (*4 of 9*), *Add to album*, *Show in Explorer*, *Open in the default app*, *Move to the Recycle Bin* and *Details*.
  Arrows to either side; the day's items in a strip below. *Details*: Taken (with where the date comes from), Camera,
  File (with *Show in Explorer* and *Copy path*), Location (with *Open in a map*), Albums (the album of its folder and
  the user's own it is in), Modified and Added. A video has the player's controls in place of the strip.
- **Albums**: *All*, *My albums* and *From folders*, newest first, with *New album*. *My albums* are those made in
  Gallery; *All* shows their first row and *Show all*. *From folders* are found by themselves (`architecture.md`, *Albums*),
  grouped under their parent folder (*D:\Photos\2026 · 10 albums*), each cover marked *Folder*. A card has the cover,
  the name, the items and the span. An album only lists items: the files stay where they are, and deleting an album of
  one's own keeps every file. A search that finds nothing says so and offers *Clear the search*.
- **First start**: *Welcome to Gallery*; the folders to show (Pictures, Videos, OneDrive's Pictures and any other), each
  with its files and folders counted through all its subfolders; *Make an album of each folder* and *Watch these
  folders*, both on; *Start*. Browsing starts at once while indexing runs.
- **Settings**: *Library* (each folder with its items, its folders and its state, *Read again*, *Remove*, *Add a folder*;
  *Albums from folders*; *Watch the folders*; *Pause on battery*), *Thumbnails* (their size and place, *Open the folder*,
  *Make them again*), *Appearance* (theme and accent), *About* (the version, *Open source licenses*).

## Selecting and keys

| Input | Does |
| --- | --- |
| Click a day's circle | selects the whole day, or deselects it when all of it is selected; a dash shows a day partly selected |
| Click an item's circle | selects or deselects the item; the circle shows on hover, and on every item while something is selected |
| Click an item | opens it in the viewer; while something is selected, selects or deselects it instead |
| Shift-click | selects every item between the last one clicked and this one |
| Ctrl+A, Esc | selects everything; clears the selection (in the viewer: back to the timeline) |
| Ctrl+K | goes to *Search albums*; in its list ↑ ↓ choose, Enter opens, Esc closes |
| ← →, Home, End | the previous, next, first and last item in the viewer |
| I | shows or hides the details |
| Delete | moves the selection, or the item shown, to the Recycle Bin, after asking |
| Ctrl + mouse wheel, Ctrl + plus or minus | the thumbnail size in the timeline; zooms in the viewer |

## Themes and accents

Five themes and six accents, chosen apart from each other. *Same as Windows* shows Paper by day and the chosen dark theme
at night. The viewer is black in every theme.

| Token | Graphite (default) | Onyx | Charcoal | Midnight | Paper |
| --- | --- | --- | --- | --- | --- |
| `--bg` | `#0c0c0e` | `#000000` | `#232327` | `#0a0f1d` | `#f5f5f6` |
| `--sidebar` | `#0c0c0e` | `#000000` | `#1a1a1d` | `#0a0f1d` | `#fafafa` |
| `--surface` | `#1f1f24` | `#16161a` | `#111113` | `#111a2d` | `#ffffff` |
| `--surface-2` | `#26262b` | `#202026` | `#2c2c31` | `#162038` | `#ececef` |
| `--surface-3` | `#2f2f35` | `#2b2b32` | `#36363c` | `#1d2945` | `#e2e2e6` |
| `--raised` | `#28282e` | `#1c1c21` | `#36363c` | `#18233c` | `#ffffff` |
| `--line` | `#1d1d22` | `#1a1a1f` | `#2e2e33` | `#141c31` | `#e6e6e9` |
| `--border` | `#323238` | `#3a3a42` | `#3a3a40` | `#26324f` | `#e2e2e6` |
| `--text` | `#e5e7eb` | `#f8f8fa` | `#e5e7eb` | `#e4e9f5` | `#0b0b0d` |
| `--text-2` | `#a8a8b1` | `#c8c8d0` | `#b0b0b9` | `#a6b1cd` | `#52525b` |
| `--text-3` | `#878790` | `#a2a2ac` | `#95959f` | `#8995b6` | `#6b6b74` |

Onyx keeps its edges quiet, as a gallery's black is for OLED screens rather than the sun, and Midnight is a deep blue.
Charcoal's mid grey is the neutral ground photo editors use to judge colour.

| Accent | Dark themes: accent, text, on the accent | Paper: accent, text, on the accent |
| --- | --- | --- |
| Blue (default) | `#6ea8fe`, `#8ab8ff`, `#06142e` | `#2563eb`, `#1d4ed8`, `#ffffff` |
| Violet | `#a78bfa`, `#b8a2fb`, `#170b30` | `#7c3aed`, `#6d28d9`, `#ffffff` |
| Teal | `#2dd4bf`, `#4fe0cc`, `#032b26` | `#0f766e`, `#0f766e`, `#ffffff` |
| Lime | `#a3e635`, `#a3e635`, `#0b1400` | `#84cc16`, `#3f6212`, `#0b1400` |
| Amber | `#fbbf24`, `#fcc94d`, `#2b1d00` | `#f59e0b`, `#b45309`, `#1f1400` |
| Rose | `#fb7185`, `#fd8a9b`, `#3a0712` | `#e11d48`, `#be123c`, `#ffffff` |

- The accent marks the primary action, the selection, the active page and focus; never an ordinary icon.
- Text keeps 4.5:1 against its surface in every theme and accent, and an edge that has to be seen 3:1.
- A selected item shrinks inside a tile of the accent's soft tint and gets a filled circle with a tick; a selected day's
  circle is filled the same way.
- Inter is the type, bundled; figures are tabular. Icons are Lucide's, 2 px strokes.

## Words

| On the screen | Means |
| --- | --- |
| item, *9 items*, *9 selected* | a photo or a video |
| date taken, *Taken* | the date from the item's own data (`docs/architecture.md`), with where it came from |
| date modified, date added | the file's last change; when Gallery first found it |
| library folder, *Add a folder* | a folder Gallery shows, with its subfolders |
| album, *New album*, *Add to album* | a list of items; the files stay where they are |
| *My albums* | the albums made in Gallery |
| *From folders*, *Folder* | the albums found by themselves: each a folder with photos or videos, named after it |
| *Move to the Recycle Bin* | delete: the file can be put back from the Recycle Bin |
| *Show in Explorer* | opens the folder with the file selected (*Show in Finder* on a Mac) |
| *Open in the default app* | opens the file in the program Windows opens it with |

- A heading names a state (*Up to date*, *Indexing*), a button its action (*Add a folder*, *Make them again*), a
  sentence what is so and what to do.
- Nothing the app cannot know: *Files kept only online are left out until they are on this PC*, not a guess at why.
- No pop-up the browser draws: menus, selects and date pickers are the app's own, in the theme's colours.
- Lists do not reorder themselves while the user looks at them: new items take their place when they arrive, the view
  stays where it is.
