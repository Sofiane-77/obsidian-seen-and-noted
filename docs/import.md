# Import and export

[Back to the README](../README.md)

## Import

Run "Import from a site or another plugin" and drop the file there, as it is (`.zip`) or the files inside. Seen & Noted recognizes where it comes from. The window shows what it found before anything is written. "Import everything" does just that, "Choose the titles" lists what is new and what would be completed, to untick what you do not want.

Ratings are kept as they are: 8.7 out of 10 stays 8.7, even if you rate with stars. Titles you already have are only completed. A title without a sure match is listed instead of guessed: click it to choose the right one, its rating, dates and comment follow. Netflix episodes that TMDB calls something else are listed by show. Comments without a date can go in the text of the notes, if you ask for it. "Undo the last change" takes the whole import back.

Your hearts, lists, comments and start days come over when the file has them.

What has no place of its own here is kept too: tags, priority, mood, times seen, your own fields or columns and the text of the original note. The window names it, then it goes in a folded block at the end of the note, "Imported from WatchLog" for example. It is a callout of Obsidian: click to open it, with or without the plugin. Settings → Notes and folders can also show it in the sheet of the title or stop keeping it. Import again and the block is completed: what you wrote, changed or removed in it stays that way. If the original changed too, the version that has everything is kept. When each one says something else, the window asks: yours, the other one or both. If you then ask for the comments in the text of the note, they leave the block. Posters, casts, plots and the like are left out, because TMDB gives them. So are embedded pictures and blocks of code that run, like Dataview.

Some titles are only liked, commented on or in a list: nothing says you have seen them, so they are added to your watchlist only if you ask for it. Otherwise, your lists keep them as links to TMDB. A list you already have is not changed.

| Your movies are on | The file to use |
|---|---|
| Letterboxd, Trakt, IMDb, TV Time, Simkl, Netflix, Criticker, MovieLens, Rate Your Music, iCheckMovies, Filmtipset, Sofa Time, Cinemaniac, Yamtrack | their own export |
| MyAnimeList | its own export, the `.xml.gz` as it is |
| AniList, Kitsu, Anime-Planet | the file a free tool writes in the format of MyAnimeList, linked in the window. It is made by someone else. |
| SensCritique | nothing: type your username in the window. Your collection must be public. |
| Stremio, Nuvio | nothing: accept the code shown in the window on their site. |
| Jellyfin | nothing: type the address of your server, your username and your password. |
| AlloCiné, Prime Video, MUBI, Must, JustWatch, Plex, Rotten Tomatoes, FilmAffinity, Listal, Filmweb, ČSFD, Filmow, Cineplayers, Moviepilot, Douban | the file written by a free tool, linked in the window. These tools are made by other people. |
| Notion | ••• › Export › "Markdown & CSV", then the `.zip` as it is. The table is read. The text inside each page is not. |
| A spreadsheet of yours | the Excel file (`.xlsx`) as it is or a `.csv`, with a `Title` column. If it has several sheets, choose the ones to read. Your file is never changed. The year, rating (numbers, `4/5` or stars), date watched, status, type, review and a TMDB or IMDb link are read too, under their usual names in English or French. For any other name, say what the column has before you import. A column left as it is goes in the folded block. |

Any file made for the import of Letterboxd works, whatever the tool. When a file does not say it, the window asks what its ratings are out of and whether its titles were seen.

From Netflix, "Download all" at the bottom of "Viewing activity" gives titles and dates. Your thumbs are only in the `.zip` you get by [asking for all your data](https://www.netflix.com/account/getmyinfo), which can take 30 days. Drop it as it is: old stars become ratings and you choose what a thumb is worth or leave these titles without a rating. Netflix gives the names of the episodes, rarely their numbers and sometimes forgets the season. Seen & Noted looks for them on TMDB, in the other seasons too. What it cannot find is listed at the end. Prime Video has no ratings.

From TV Time, choose the `.zip` you get when you ask for your data. Movies, episodes, shows stopped or kept for later are read. So are its lists, favorites and comments. Its reactions are not ratings and are left out. When more than five movies were ticked on the same day, that day is not taken for a viewing unless you ask for it. From Simkl, the `.zip` gives more than the `.csv`, which only knows the last episode of each show.

The same window lists the movies and shows saved in the vault by Media DB, Marathoner, Media Tracker, WatchDeck, WatchLog, MediaVault, Reel, Reel Calendar, CineVault, IMDb Importer, MovieLog, Watch Sync and Obsidianz Кинотека, even when these plugins are turned off. The first steps also say what was found. If you already have titles, a line above your library offers them until you import them or choose "No thanks". Nothing is added before you confirm. Their notes and files are only read: Seen & Noted creates its own notes, with the status, ratings, dates, episodes, favorites and lists it finds. Both plugins named MovieLog are read, the Chinese one with its note for each year too. The rest of their fields and the text of their notes go in the folded block described above. Ratings out of 10 or 100 are shown on your scale; check the scale shown in the window, some plugins do not say which one they use.

From Stremio come the movies and episodes you have seen and the titles of your library, which go to your watchlist. A movie started for less than five minutes was only opened: it does not count as watched. You can change this limit. Stremio only keeps the date of the last episode played of a show. When its list of episodes does not match, the show is added as in progress and nothing is ticked.

Nuvio works the same way, with a date for each episode. It is experimental: if something is wrong, open an issue.

From Watch Sync, the notes are recognized by their link to Stremio or Nuvio or by the settings of the plugin, whatever names you gave to the properties. Episodes ticked in the text of the note are read.

From Jellyfin, movies and episodes come with the date they were last watched. Jellyfin also gives a date to what you tick by hand: when several titles were ticked within a minute, their date is left out. What you have not seen and a list of your favorites are added only if you ask for it. Do it again whenever you like: only what is new is added.

### Anime

MyAnimeList and the sites like it have one title per season, TMDB has one per show. Seen & Noted puts them together: the episodes you have seen go to the right season, with the day you started and the day you finished. Movies stay movies.

Each season keeps its rating and the show gets their average. You can turn this average off in the window. The status is the one of the last season you started. How many times you watched a title goes in the folded block of its note.

The link between both sites comes from [anime-lists](https://github.com/Fribb/anime-lists), a list kept by volunteers. A title it does not know is looked for by its name; without a sure match, you choose. Episodes that TMDB does not have are listed at the end.

### Being told what is new

Settings → "Tell me what is new on my services", off by default. Once a day, Seen & Noted looks at what you watched on the services you are connected to and says for example "3 updates from Jellyfin". Click to choose what to add. Nothing is written without you and what you left out is not offered again, unless something changes. "Look for what is new on my services now" does it at once and shows everything.

## Export

"Export the library" writes `.csv` files in an `Export` folder next to your notes. Choose where they go:

- Letterboxd: movies only, with a line per viewing and another file for the watchlist.
- Trakt: movies, shows and each episode seen.
- Simkl or TMDB: movies and shows. The format only has room for the last episode seen of each show.
- SensCritique: movies and shows with their ratings. It does not take dates.
- Yamtrack: movies, shows and each episode seen.
- Everything, for a spreadsheet. Seen & Noted can read this one again.

When a site does not take a rating as precise as yours (8.7 on Trakt for example), the window says how many titles are concerned and shows what they become: to the nearest, always up or always down. Your notes keep the exact rating, so does the spreadsheet.

From the second export on, you can send only what is new since the last one. What you removed from your library stays on the site.

An older export is never replaced.

## Add from a phone

Share a movie from another app, choose Obsidian, then "Add to Seen & Noted". A TMDB or IMDb link opens the form of that title. Letterboxd, JustWatch and Trakt links or plain text start a search. For shortcuts and bookmarks, `obsidian://seen-and-noted?add=` followed by the encoded link or title does the same.
