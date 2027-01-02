# Search

[Back to the README](../README.md)

Type these in the search of the library or after `search:` in a [widget](notes.md#widgets).

In the plugin, "Help" has examples to try. It is in the menu of the library, in the settings and in the commands.

No need to know them all: type "nol" and the library offers "Directed by Christopher Nolan". One click writes the search for you. When nothing is found, it offers to add the title you typed or to clear the filters that hide it.

| Search | Finds |
| --- | --- |
| `nolan` | the word in titles, genres, people, studios and sagas |
| `"de niro"` | the exact phrase |
| `pacino\|"de niro"` | either one |
| `-genre:horror` | everything but |
| `year:>=2010 rating:>4 runtime:<120` | numbers. Ratings follow your scale: `rating:>8` if you rate out of 10 |
| `age:<=10` | what a child of 10 can watch, when the age rating is known |
| `watched:2026-05` | seen in May 2026 |
| `watched:>=2026-05` | seen since May 2026 (`>`, `<` and `<=` work too) |
| `views:>1` | seen more than once |
| `status:watchlist` | what waits in your watchlist. Also `"in progress"`, `paused`, `dropped`, `watched`, `complete` or [a status of yours](settings.md#your-own-statuses) |
| `status:none` | without a status |
| `type:movie` | movies. `type:show` and `type:anime` work too |
| `is:unrated` | not rated yet. `is:rated` is the opposite |
| `is:favorite` | with a heart |
| `is:rewatch` | marked to rewatch |
| `priority:high` | one of [your fields](settings.md#my-fields), by its name. `price:>10` for a number and `subtitled:yes` for a yes or no |
| `acting:>4` | one of [your criteria](settings.md#by-criterion) |
| `mood:light` | one of [your moods](settings.md#moods) |
| `is:anime` | Japanese animation. `-is:anime` hides it |

Everything combines: `type:movie status:watchlist runtime:<100` is a short movie to watch, `status:paused|status:dropped` one or the other, `is:watched is:unrated` what you have seen without rating it. `is:` also takes a type or a usual status.

A usual status finds the ones of yours that mean the same: if "This summer" counts as to watch, `status:watchlist` finds it too. `status:"this summer"` finds only that one. `watched` and `complete` are the same for a show. The names you gave to the usual statuses work, like the English and the French ones. If one of [your fields](settings.md#my-fields) is called "Type" or "Statut", that word is for your field: use `is:` or `status:`.

Other fields: `title`, `actor`, `director`, `writer`, `studio`, `saga`, `network` (the channel a show was made for), `on` (platform), `with`, `at`, `quote`, `warning` (your [content warnings](settings.md#content-warnings), once turned on), `lang`, `country`. French names work too (`statut:à-voir`, `type:film`, `est:sans-note`, `est:favori`, `année`, `note`, `durée`, `acteur`, `réal`, `sur`, `vu`, `envie`, `humeur`…). A name with a space goes without it or between quotes. Accents do not matter.
