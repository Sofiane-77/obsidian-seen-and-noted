# Import and export

[Back to the README](../README.md)

## Import

Run "Import from a site or another plugin". The window goes step by step:

1. **Source**: choose your site in the menu to see how to get its file, then drop it as it is (`.zip`) or the files inside. If you already have the file, just drop it: Seen & Noted recognizes where it comes from. A tracker already used in this vault is listed below.
2. **Check**: what was found and, only when the file does not say it, a few questions like the scale of its ratings.
3. **Choose**: what is new and what would be completed, to untick what you do not want. "Import everything" skips this step.
4. **Done**: what was added, with a button to undo it all.

Nothing is written before you confirm.

### What happens to your titles

- Ratings are kept as they are: 8.7 out of 10 stays 8.7, even if you rate with stars.
- Hearts, lists, comments and start days come over when the file has them.
- Titles you already have are only completed. A list you already have is not changed.
- When several titles have the same name, the year decides, then the one that is much better known. "Not the right one?" is next to these titles in the Choose step, to take another one.
- A title without a sure match is listed instead of guessed. Click it to choose the right one: its rating, dates and comment follow.
- Titles only liked, commented on or in a list are added to your watchlist only if you ask for it: nothing says you have seen them. Otherwise, your lists keep them as links to TMDB.
- The number of times you saw a title is kept too, in `seen_without_date` for the ones that have no date.
- From WatchLog, titles keep the day you added them there.
- Comments without a date can go in the text of the notes, if you ask for it.
- Netflix episodes that TMDB calls something else are listed by show.

### What has no place here

Tags, priority, mood, your own fields or columns and the text of the original note are kept too. The window names them, then they go in a folded block at the end of the note, "Imported from WatchLog" for example. It is a callout of Obsidian: click to open it, with or without the plugin. To change one of them from the sheet, put it in [your fields](settings.md#my-fields): the end of the import offers it.

In Settings → Notes and folders, you can show this block in the sheet of the title or stop keeping it.

Posters, casts, plots and the like are left out, because TMDB gives them. So are embedded pictures and blocks of code that run, like Dataview.

### Importing again

The folded block is completed. What you wrote, changed or removed in it stays that way.

- Only one version changed: that one is kept.
- One version has everything the other says: the most complete one is kept.
- Each one says something else: the window asks. Yours, the other one or both, with the differences in bold. From three questions on, you can answer for all of them at once.

If you ask for the comments in the text of the note later, they leave the block.

### Which file to use

| Your movies are on | The file to use |
|---|---|
| Letterboxd, Trakt, IMDb, TV Time, Simkl, Netflix, Criticker, MovieLens, Rate Your Music, iCheckMovies, Filmtipset, Sofa Time, Cinemaniac, Yamtrack | their own export |
| MyAnimeList | its own export, the `.xml.gz` as it is |
| AniList | [your account](#from-your-account) or the file of the free tool below |
| Kitsu, Anime-Planet | the file a free tool writes in the format of MyAnimeList, linked in the window. It is made by someone else. |
| SensCritique | nothing: type your username in the window. Your collection must be public. |
| Stremio, Nuvio | nothing: accept the code shown in the window on their site. |
| Jellyfin | nothing: type the address of your server, your username and your password. |
| AlloCiné, Prime Video, MUBI, Must, JustWatch, Plex, Rotten Tomatoes, FilmAffinity, Listal, Filmweb, ČSFD, Filmow, Cineplayers, Moviepilot, Douban | the file written by a free tool, linked in the window. These tools are made by other people. |
| Notion | ••• › Export › "Markdown & CSV", then the `.zip` as it is. The table and the text of each page are read. When nothing tells two pages with the same name apart, the texts of both are kept. |
| A spreadsheet of yours | the Excel file (`.xlsx`) as it is or a `.csv`, with a `Title` column. If it has several sheets, choose the ones to read. Your file is never changed. The year, rating (numbers, `4/5` or stars), date watched, status, type, review and a TMDB or IMDb link are read too, under their usual names in English or French. For any other name, say what the column has before you import. A column left as it is goes in the folded block. |

Any file made for the import of Letterboxd works, whatever the tool. When a file does not say it, the window asks what its ratings are out of and whether its titles were seen.

From Netflix, "Download all" at the bottom of "Viewing activity" gives titles and dates. Your thumbs are only in the `.zip` you get by [asking for all your data](https://www.netflix.com/account/getmyinfo), which can take 30 days. Drop it as it is: old stars become ratings and you choose what a thumb is worth or leave these titles without a rating. Netflix gives the names of the episodes, rarely their numbers and sometimes forgets the season. Seen & Noted looks for them on TMDB, in the other seasons too. What it cannot find is listed at the end. Prime Video has no ratings.

From Letterboxd, short series like Chernobyl are added as shows. Episodes it lists as movies, like the ones of Black Mirror, are ticked in their show with your rating and review. A movie with another release year or another name on TMDB is found too, when nothing else could be the one.

From Trakt, choose the `.zip` of Settings › Data as it is. What you own there becomes a list called "Collection", with the format and the day in the folded block. It does not count as watched and you can turn this list off in the window. Shows you dropped after a few episodes are marked as stopped.

From TV Time, choose the `.zip` you get when you ask for your data. Movies, episodes, shows stopped or kept for later are read. So are its lists, favorites and comments. Its reactions are not ratings and are left out. When more than five movies were ticked on the same day, that day is not taken for a viewing unless you ask for it. From Simkl, the `.zip` gives more than the `.csv`, which only knows the last episode of each show.

The same window lists the movies and shows saved in the vault by Media DB, Marathoner, Media Tracker, WatchDeck, WatchLog, MediaVault, Reel, Reel Calendar, CineVault, IMDb Importer, MovieLog, Watch Sync and Obsidianz Кинотека, even when these plugins are turned off. The first steps also say what was found. If you already have titles, a line above your library offers them until you import them or choose "No thanks". Nothing is added before you confirm. Their notes and files are only read: Seen & Noted creates its own notes, with the status, ratings, dates, episodes, favorites and lists it finds. Both plugins named MovieLog are read, the Chinese one with its note for each year too. The rest of their fields and the text of their notes go in the folded block described above. Ratings out of 10 or 100 are shown on your scale; check the scale shown in the window, some plugins do not say which one they use.

From Stremio come the movies and episodes you have seen and the titles of your library, which go to your watchlist. A movie started for less than five minutes was only opened: it does not count as watched. You can change this limit. Stremio only keeps the date of the last episode played of a show. When its list of episodes does not match, the show is added as in progress and nothing is ticked.

Nuvio works the same way, with a date for each episode. It is experimental: if something is wrong, open an issue.

From Watch Sync, the notes are recognized by their link to Stremio or Nuvio or by the settings of the plugin, whatever names you gave to the properties. Episodes ticked in the text of the note are read.

From Jellyfin, movies and episodes come with the date they were last watched. Jellyfin also gives a date to what you tick by hand: when several titles were ticked within a minute, their date is left out. What you have not seen and a list of your favorites are added only if you ask for it. Do it again whenever you like: only what is new is added.

### From your account

Trakt, Simkl, MyAnimeList and AniList can be read without a file. Choose the site in the import window, then "Or read my account, without a file".

These sites give a number, the Client ID, to each app. You create yours once, for free. The window tells you what to write. The secret they may show is not needed.

AniList shows a long code once you have accepted. Copy it whole and paste it in the window. It lasts a year, then Seen & Noted asks you to connect again.

### Send what you watch

Once connected, "Send" in the settings, under "Import and export", compares your notes with the account. You see how many viewings, episodes, ratings and statuses are missing there before anything leaves. You can leave out a part of them.

- Seen & Noted adds or updates entries without requesting deletions. What you delete here stays there.
- A rating that is already there stays the first time. After that, the one you change here replaces it.
- A movie or an episode watched a day apart on both sides is the same viewing.
- On Trakt, a movie or a show seen again leaves with the days of each time, also the ones from before you started the show again. A viewing without a day is sent only if the account has none of that movie or episode, without making one up.
- When you correct a day that was already sent, nothing is added on Trakt and the old day stays there. A viewing leaves by itself when your note has more of them than Trakt. When a day there is not in your note any more, the title is under "another day on Trakt" in the window and waits for you: turn on "Seen once more" if it is a new viewing. To have the right day there, remove the old viewing on Trakt: yours leaves the next time.
- Trakt also gets your ratings of seasons and episodes, with the same rule as the others. The average of a season stays here, only a rating you gave is sent. Comments stay here.
- "Send my next changes by themselves" does it a few seconds after each change. It is off until you turn it on. When there is a lot at once, after an import for example, it asks you first. If you were already sending to Trakt before these ratings and earlier viewings could go, they wait until you press "Send" once.
- Trakt keeps every viewing, Simkl the first one. Simkl has no place for the ratings of seasons and episodes. MyAnimeList and AniList only have anime, one title per season. Their number of episodes never goes back. AniList also gets the day you started and the day you finished, when your note says them and it has none.

AniList takes few requests at a time: count about two seconds for each season sent. You can stop and go on later. Only your own list is read there: titles, posters and episodes still come from TMDB.

## Anime

MyAnimeList and the sites like it have one title per season, TMDB has one per show. Seen & Noted puts them together: the episodes you have seen go to the right season, with the day you started and the day you finished. Movies stay movies.

Each season keeps its rating and the show gets their average. You can turn this average off in the window. The status is the one of the last season you started. How many times you watched a title goes in the folded block of its note.

The link between both sites comes from [anime-lists](https://github.com/Fribb/anime-lists), a list kept by volunteers. A title it does not know is looked for by its name; without a sure match, you choose. Episodes that TMDB does not have are listed at the end.

### Being told what is new

Settings → "Tell me what is new on my services", off by default. Once a day, Seen & Noted looks at what you watched on the services you are connected to and says for example "3 updates from Jellyfin". Click to choose what to add. Nothing is written without you and what you left out is not offered again, unless something changes. "Look for what is new on my services now" does it at once and shows everything.

## Export

"Export the library" writes `.csv` files in an `Export` folder next to your notes. Choose where they go:

- Letterboxd: movies only, with a line per viewing and another file for the watchlist.
- Trakt: movies, shows and each episode seen, with its days. Without a TMDB number, a title goes by its IMDb number.
- Simkl or TMDB: movies and shows. The format only has room for the last episode seen of each show, with its day.
- SensCritique: movies and shows with their ratings. It does not take dates.
- Yamtrack: movies, shows and each episode seen, with its days and the ratings of the seasons. It needs a TMDB number.
- Everything, for a spreadsheet: favorites, titles to rewatch, plans, lists, episodes seen, moods, ratings by criterion and your own fields included. Seen & Noted can read this one again.

When a site does not take a rating as precise as yours (8.7 on Trakt for example), the window says how many titles are concerned and shows what they become: to the nearest, always up or always down. Your notes keep the exact rating, so does the spreadsheet.

From the second export on, you can send only what is new since the last one. What you removed from your library stays on the site.

When a title cannot go to a site, the window gives its name. An older export is never replaced.

## Add from a phone

Share a movie from another app, choose Obsidian, then "Add to Seen & Noted". A TMDB or IMDb link opens the form of that title. Letterboxd, JustWatch and Trakt links or plain text start a search. For shortcuts and bookmarks, `obsidian://seen-and-noted?add=` followed by the encoded link or title does the same.
