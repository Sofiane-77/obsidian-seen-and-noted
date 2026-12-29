// Where the files come from. The texts are in i18n: importHelp.<id>, or one text for all the sites with a tool.
// more: a page that gives a more complete file, after a wait
export interface Site { id: string; name: string; url: string; more?: string }

export const OWN_EXPORT = [
	{ id: 'letterboxd', name: 'Letterboxd', url: 'https://letterboxd.com/settings/data/' },
	{ id: 'trakt', name: 'Trakt', url: 'https://trakt.tv/settings/data' },
	{ id: 'imdb', name: 'IMDb', url: 'https://www.imdb.com/list/ratings/' },
	{ id: 'tvtime', name: 'TV Time', url: '' },
	{ id: 'simkl', name: 'Simkl', url: 'https://simkl.com/apps/' },
	{ id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/viewingactivity', more: 'https://www.netflix.com/account/getmyinfo' },
	// Read from the name of the user
	{ id: 'senscritique', name: 'SensCritique', url: 'https://github.com/phileastv/SensBoxd' },
	// Read from the account of the user
	{ id: 'stremio', name: 'Stremio', url: 'https://www.stremio.com/' },
	{ id: 'nuvio', name: 'Nuvio', url: 'https://nuvio.tv/' },
	// Read from the server of the user
	{ id: 'jellyfin', name: 'Jellyfin', url: 'https://jellyfin.org/' },
	{ id: 'myanimelist', name: 'MyAnimeList', url: 'https://myanimelist.net/panel.php?go=export' },
	{ id: 'criticker', name: 'Criticker', url: 'https://www.criticker.com/resource/ratings/conv.php?type=csv' },
	{ id: 'movielens', name: 'MovieLens', url: 'https://movielens.org/profile/settings/import-export' },
	{ id: 'rym', name: 'Rate Your Music', url: 'https://rateyourmusic.com/' },
	{ id: 'icheckmovies', name: 'iCheckMovies', url: 'https://www.icheckmovies.com/' },
	{ id: 'filmtipset', name: 'Filmtipset', url: 'https://www.filmtipset.se/' },
	{ id: 'sofatime', name: 'Sofa Time', url: '' },
	{ id: 'cinemaniac', name: 'Cinemaniac', url: '' },
	{ id: 'yamtrack', name: 'Yamtrack', url: '' },
	{ id: 'notion', name: 'Notion', url: '' },
] as const satisfies readonly Site[];

// Someone made a tool that writes the file. FilmAffinity and Listal: RatS saves a .json that Seen & Noted reads
export const WITH_TOOL: readonly Site[] = [
	// They write the file of MyAnimeList. The API of AniList is not for other trackers.
	{ id: 'anilist', name: 'AniList', url: 'https://malscraper.azurewebsites.net/' },
	{ id: 'kitsu', name: 'Kitsu', url: 'https://malscraper.azurewebsites.net/' },
	{ id: 'animeplanet', name: 'Anime-Planet', url: 'https://malscraper.azurewebsites.net/' },
	{ id: 'allocine', name: 'AlloCiné', url: 'https://github.com/poudlardo/allocine2letterboxd' },
	{ id: 'prime', name: 'Prime Video', url: 'https://github.com/twocaretcat/watch-history-exporter-for-amazon-prime-video' },
	{ id: 'mubi', name: 'MUBI', url: 'https://github.com/bartkl/mubi2letterboxd' },
	{ id: 'must', name: 'Must', url: 'https://dj-frixz.github.io/export-mustapp-data' },
	{ id: 'justwatch', name: 'JustWatch', url: 'https://gist.github.com/rvighne/cb12f4d57ebb5a739ed5017021e8f85f' },
	{ id: 'plex', name: 'Plex', url: 'https://github.com/mtimkovich/plex2letterboxd' },
	{ id: 'rottentomatoes', name: 'Rotten Tomatoes', url: 'https://github.com/kostis90gr/rottentomatoestoletterboxd' },
	{ id: 'filmaffinity', name: 'FilmAffinity', url: 'https://github.com/StegSchreck/RatS' },
	{ id: 'listal', name: 'Listal', url: 'https://github.com/StegSchreck/RatS' },
	{ id: 'filmweb', name: 'Filmweb', url: 'https://github.com/jserwatka/filmweb2letterboxd' },
	{ id: 'csfd', name: 'ČSFD', url: 'https://github.com/jakubvalenta/csfd-export' },
	{ id: 'filmow', name: 'Filmow', url: 'https://github.com/yanari/filmow_to_letterboxd' },
	{ id: 'cineplayers', name: 'Cineplayers', url: 'https://github.com/caiosantosf/cineplayers2letterboxd' },
	{ id: 'moviepilot', name: 'Moviepilot', url: 'https://github.com/krumax/moviepilot_to_letterboxd' },
	{ id: 'douban', name: 'Douban', url: 'https://github.com/niall133/dou_archive' },
];
