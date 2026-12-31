# Network use

[Back to the README](../README.md)

The plugin contacts TMDB (`api.themoviedb.org` and `image.tmdb.org`), with your own free API key. Without a key, `api.themoviedb.org` is never contacted. Once you have chosen your platforms, it checks your watchlist there once a day; this can be turned off. If you turn on "Keep shows up to date", it also asks for the shows that have not ended, once a day. If you turn on "Tell me what came out", it asks once a day for the dates of your shows and of the movies of your watchlist. This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB. Streaming platforms come from JustWatch.

Without a TMDB key, what you type in the search goes to `v3-cinemeta.strem.io`, the public catalogue of Stremio. The IMDb numbers of the results go to `query.wikidata.org`, for their TMDB number and their name in your language. Posters come from `images.metahub.space`. Turn off "Search without a key" in the features and nothing is asked without a key.

What TMDB says about the sheets you open is kept on your device (IndexedDB) to read them without a connection, for six months at most and never with your key. Nothing more is asked for this, except when you choose "Before a trip". Turn off "Sheets without a connection" in the features to stop it.

Links to `www.themoviedb.org`, `www.imdb.com` and other sites open in your browser, only when you click them. The plugin itself asks them for nothing.

If you add an [OMDb](https://www.omdbapi.com/apikey.aspx) key, the IMDb identifier of a title is sent to `www.omdbapi.com` when you open its sheet, to show the ratings of other sites. Without this key, OMDb is never contacted: the IMDb identifier is sent to `v3-cinemeta.strem.io` instead, the public catalogue of Stremio, for the IMDb rating alone. Cinemeta is also asked when you add or update a title, to keep this rating in the note. It is not an official source of IMDb and may stop working. Turn off “IMDb, Rotten Tomatoes, Metacritic” in the features and neither is contacted. Its content is under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) and it is not affiliated with IMDb.

“Something like…” sends TMDB the numbers of the titles you start from and your filters (genre, decade, length, rating), only when you use it.

The lists of movies in theaters and coming soon also send TMDB the country chosen in the settings. Turn off "Right now" in the features and none of these lists is asked for.

If you turn on the content warnings and add a [DoesTheDogDie](https://www.doesthedogdie.com) key, opening the sheet of a title asks `www.doesthedogdie.com` for its votes. It gets your key and the IMDb number of the title, then its TMDB number or its name when it does not find it. The settings of the warnings ask it for the list of its subjects. On the sheet of a show, "In which episodes?" sends the number of the one subject you click. Otherwise the subjects you chose are never sent. The answers are kept in the folder of the plugin for 30 days at most and deleted when you remove the key or turn off the warnings. If you choose to keep these warnings in your notes, they stay there until you remove them and the site is asked less often. Without a key, this site is never contacted. Your key is personal: read [their terms](https://www.doesthedogdie.com/api/terms) before you ask for one. Powered by DoesTheDogDie.com. Seen & Noted is not affiliated with it.

A trailer opened in Obsidian is played by YouTube (`www.youtube-nocookie.com`). Nothing is asked to YouTube before you click. You can choose to open trailers in your browser instead.

When a sheet opens or a title is added, its TMDB number is sent to `query.wikidata.org`, for its awards and the book it comes from. Turn off “Awards” and “The book behind it” in the features and this request is never made. [Wikidata](https://www.wikidata.org/) is in the public domain.

“Find quotes”, on the sheet of a title, sends its TMDB number to `query.wikidata.org`, then asks the Wikiquote of the language on screen for its page, for example `fr.wikiquote.org` or `it.wikiquote.org`. Another language is only asked when you choose it or when the first one has nothing. Nothing is sent before you click. The quotes come from [Wikiquote](https://www.wikiquote.org/), under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

If you import from SensCritique with your username, this name is sent to `apollo.senscritique.com` to read your public collection. Nothing is sent before you click. The name is not kept. This is the address the site itself uses, not an official API: it may stop working. Seen & Noted is not affiliated with SensCritique.

If you import a file from MyAnimeList or connect MyAnimeList or AniList, Seen & Noted downloads the list that links its titles to TMDB from `raw.githubusercontent.com`, once until Obsidian is closed. Your file is read on your device: nothing from it is sent there. The list is [anime-lists](https://github.com/Fribb/anime-lists) by Fribb, under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). Seen & Noted is not affiliated with MyAnimeList.

If you connect Trakt, Simkl, MyAnimeList or AniList, you accept it on their site and Seen & Noted never sees your password. The access they give is kept with your other keys and deleted when you disconnect. Trakt and Simkl are also told to cancel it. Your account is read when you import, when you open the "Send" window and once a day if you turned on "Tell me what is new on my services". It uses `auth.trakt.tv` and `api.trakt.tv` for Trakt, `api.simkl.com` for Simkl, `myanimelist.net` and `api.myanimelist.net` for MyAnimeList, `anilist.co` and `graphql.anilist.co` for AniList.

What is sent there: the TMDB and IMDb numbers of your titles, the days you watched them, their episodes, ratings and statuses. MyAnimeList only gets the number of episodes, the rating and the status of your anime. AniList gets the same and the days you started and finished. Your comments, quotes, people and places are never sent. Nothing leaves before you click "Send", unless you turn on "Send my next changes by themselves" for that account. Nothing is ever removed from an account. What an account already has is written in a file of the plugin folder, `accounts.json`, so nothing is sent twice.

The comments of a sheet come from Trakt. When you click, the TMDB number of the title goes to `api.trakt.tv`, without your account. Seen & Noted is not affiliated with Trakt, Simkl, MyAnimeList or AniList.

If you connect a Jellyfin server, Seen & Noted contacts that address and no other: to read what you have and what you watched, during an import, when a sheet opens, when “Jellyfin” is chosen in “What to watch” or once a day if you asked to be told what is new. Your password is used once and not kept. The server gives an access instead, kept with your other keys and cancelled when you disconnect. Nothing is changed on the server. Seen & Noted is not affiliated with Jellyfin.

If you connect Stremio, Seen & Noted asks `link.stremio.com` for a code. Once you have accepted it, it reads your library on `api.strem.io` and the list of episodes of your shows on `v3-cinemeta.strem.io`. If you connect Nuvio, it does the same with `api.nuvio.tv`. Your password is never asked: the access they give is kept with your other keys and deleted when you disconnect. Nothing is changed in your account. These services are read during an import and once a day if you turned on "Tell me what is new on my services". These are not official APIs: they may stop working. Seen & Noted is not affiliated with Stremio or Nuvio.
