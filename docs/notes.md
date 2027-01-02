# Your notes

[Back to the README](../README.md)

[Widgets](#widgets) · [Lists](#lists) · [Episodes](#episodes) · [Daily notes](#daily-notes) · [People](#people) · [Note template](#note-template) · [Properties](#properties)

## Widgets

"Insert a widget in the note" writes one of these blocks for you:

````markdown
```seen-and-noted
show: posters
search: genre:drama rating:>=4
sort: rating
limit: 6
```
````

- `show`: `posters`, `list`, `card`, `episodes`, `grid`, `upcoming`, `goal`, `memories` (seen on this day in earlier years; in a daily note, the day of the note), `quote` or `stats`
- `list`: the name of one of your lists, in its order
- `figures`: the numbers of `stats`, in your order: `films`, `shows`, `viewings`, `time`, `average`, `left` (what waits in your watchlist)
- `year`: a year or `this`, for `stats`
- `search`: same words as in the library. `status:watchlist` shows what you have to watch
- `sort`: `watched`, `title`, `rating`, `average`, `release`, `runtime` or the name of [one of your fields](settings.md#my-fields), then `asc` or `desc` if needed
- `title`: the title of a `card` or the show of `episodes` and `grid`. In the note of a movie, an empty block is about that movie.

`episodes` shows the next episode and the seasons of a show, to tick without leaving the note. It is the same list as on the sheet: ticking here or there does the same thing. Only the block is written in your text. In the note of the show itself, `show: episodes` is enough. Put it in your template and every new show has it.

`grid` is the same show as small squares, one for each episode. A click ticks one. A right click shows its title and the rest without ticking it.

"Create a base of your library" makes a `.base` file with the poster view. It can be sorted, grouped and filtered like any base.

## Lists

A list is a note with `seen-and-noted: list` in its properties, wherever it is:

```markdown
---
seen-and-noted: list
ranked: true
---
Any text you like.

1. [[Heat (TMDB-M949)|Heat]] the best heist
2. [[Se7en (TMDB-M807)|Se7en]]
```

A line can also link to TMDB, `[Ran (1985)](https://www.themoviedb.org/movie/11645)`, for a title that is not in your library. It finds your note by itself once you add the title.

"Share the list" copies it as a text to send in any app, without your ratings and comments unless you ask for them. "Paste a list" makes a list from such a text or from any text with one title per line. The titles are added to your library only if you choose so.

Reorder it in the "Lists" tab or by hand. Your text and your comments stay.

The ranking made with duels is such a list, with `duel: Movie` or `duel: Series`. You can rename it and reorder it: the next duels start from your order.

## Episodes

The icon at the end of an episode makes its note (for example `Episodes/Fargo/Fargo S1E3.md`) or opens it. No note is made until you ask. "Insert a link to an episode" does it while you write:

```markdown
---
seen-and-noted: episode
title: A Muddy Road
show: "[[Fargo (TMDB-TV60622)|Fargo]]"
show_id: 60622
season: 1
episode: 3
aired: 2014-04-29
url: https://www.themoviedb.org/tv/60622/season/1/episode/3
---
```

A season can have its note too, with the same icon next to "Rate" when the season is open (for example `Episodes/Fargo/Fargo S1.md`). It has `seen-and-noted: season`, the show, the number of episodes and the first day it aired. Below, you write what you want.

You can rename and move these notes. What you have seen and your ratings stay in the note of the show.

TMDB offers other orders for some shows: "Episode order", above the episodes, changes how they are shown. The note keeps the usual numbers of TMDB, so you can change your mind at any time.

The notes of episodes, the notes of seasons and the links can each be turned off in "Customize".

## Daily notes

Two settings, both off at first, in Settings → "Daily note":

- "Write in the daily note" adds a line when you mark a title as watched.
- "Read what you write in your daily notes" does the opposite. You type, the library offers to add it on the day of the note.

```markdown
- 21:38 📺 [[Frasier]] S03E08
- [[Frasier]] S03E09-E11, 4/5
- [[Heat]] 4/5, even better the second time
- Watched [[Ronin]]
```

The line needs the link of the title. For a show, write the episodes: `S03E08`, `3x08`, `S03E08-E10` or `S03E08, E11`. For a movie, put the link at the start of a list item or give a rating: `4/5`, `8/10` or `★★★★`. The rest becomes your comment. With several episodes in a line, only the episodes are kept.

A clear line is ticked in advance: a rating, episodes, "watched", a time, a ticked task or 🎬. A link alone, "started" or an episode in the middle of a sentence waits for you to tick it, with the line you wrote. "Yesterday" counts for the day before. If you add your rating to the line later, it is offered to complete the viewing. What is already in your notes is never replaced: when you see a movie again, your earlier rating stays with its own day.

A task that is not ticked, a title marked `#to-watch` and a line with "tonight" or "tomorrow" are left out. Nothing is added until you say yes, one "Undo" takes everything back and your daily notes are never changed. The folder and the date format are the ones of your daily notes in Obsidian. Periodic Notes works too.

## People

"Make a note", on the page of an actor, a director or a writer, creates their note in a `People` folder. It is never done for you. Their photo, their biography and the titles of your library are in it: posters that stay up to date, plain links or nothing. Choose this and the folder in "Features", under "Notes about people".

```yaml
seen-and-noted: person
name: Michael Mann
person_id: 638
born: 1943-02-05
```

You can rename, move and write in it. If you already have a note with their full name, the button opens it instead of making another one. "Open its sheet" in the menu of the note goes back to their page.

## Note template

Settings → "Note template" changes what new notes look like, with a preview:

- the file name, for example `{{title}} ({{year}})`
- the properties: leave some out, give them your own names and change their order
- genres and people as text, lists or links
- the content, copied from a note of your vault: `## My review`, `{{overview}}`, your own properties…
- "Other content for shows", if movies and shows should not start with the same note. The example for shows has the list of episodes in it. If you turn it on and leave a field empty, those notes start without a text.

Older notes keep working with their names. A button can convert them and it can be undone.

## Properties

`watched` is a plain list of dates. For a movie started one day and finished another, it is the day you finished it and `from:` keeps the first one. While the movie is in progress, that first day waits in `started` and `stopped_at` says where you left it, in minutes. These other properties appear only when needed and stay easy to read and edit:

```yaml
favorite: true
rewatch: true
started: 2026-12-19
stopped_at: 72
planned: 2026-12-31
planned_at: Netflix
seen_without_date: 2
watch_notes:
  - 2026-12-20 · 4.5/5 · from: 2026-12-19 · with: Paul, Marie · at: Cinema · Even better the second time
quotes:
  - I'll be back.
content_warnings:
  - Animal death
reported_warnings:
  - Suicide
disputed_warnings:
  - Jump scares
unlikely_warnings:
  - Vomiting
warnings_page: https://www.doesthedogdie.com/media/10752
warnings_checked: 2026-12-30
seen_episodes:
  - S1E1-10
  - S2E1-5
skipped_episodes:
  - S2E6
episode_dates:
  - 2026-07-03 · S1E9-10, S2E1-5
episode_notes:
  - S1 · 4/5 · Slow start
  - S1E9 · 5/5
earlier_runs:
  - 2025-01-03 → 2025-03-02 · S1E1-10, S2E1-8 · 4.5/5
banner: "[[Films/Banners/movie-949-banner-own.jpg]]"
banner_position: 35
rating_details:
  - Screenplay · 4/5
  - Music · 4.5/5
moods:
  - light
```

`moods` is there only when you chose yourself the moods a title is for. One of yours is written with its name.

Your own properties stay as they are. "My fields" can show them on the sheet: see [Make it yours](settings.md#my-fields).

`imdb_rating`, `rotten_tomatoes`, `metacritic`, `tagline`, `awards` and `based_on` keep [the essentials of other services](settings.md#what-the-notes-keep). They are missing when nothing is known or when your note already has them under another name.

`season_episodes` is the number of episodes of each season, like `S1 (25), S2 (12), S0 (8)` where `S0` is the specials. `tmdb_banner` is the address of the banner of TMDB; `banner` stays the one you chose. `cast_roles` is there only if you [asked for it](settings.md#what-the-notes-keep).

`found_on` is the page of a title that TMDB does not have, on the site that knows it. It brings the new episodes and goes away once the note is linked to TMDB.

`seen_without_date` is the number of times you saw a title without knowing the day: "I do not remember when", under "Add a viewing", adds one. The statistics and the journal only count the dates.

`added` is the day you added the title. New notes have it, so "Date added" stays right when your vault is copied to another device. Without it, the date of the file counts.

Ratings are kept out of 5, whatever your scale: 8.7 out of 10 is written `4.35`.
