import { newTitle, toDay, toRating, type ImportedTitle } from './importedTitle';
import { mediaKey, type MediaType } from './media';
import { toNumber, toText } from './frontmatter';
import { tickedTogether } from './player';
import { toImdbId } from './table';
import { withoutBulkDays } from './tvTime';

// The account the user is connected to. The token is kept apart, with the keys.
export interface JellyfinAccount {
	url: string;
	user: string;
	userName: string;
	serverId: string;
	serverName: string;
	// Before 10.9 the addresses of its pages are written "#!/"
	isOld: boolean;
}

export interface JellyfinItem {
	Id?: string;
	Name?: string;
	OriginalTitle?: string;
	Type?: string;
	ProductionYear?: number;
	ProviderIds?: Record<string, string | undefined>;
	SeriesId?: string;
	// Season and episode. A file can hold several episodes.
	ParentIndexNumber?: number;
	IndexNumber?: number;
	IndexNumberEnd?: number;
	UserData?: { Played?: boolean; LastPlayedDate?: string; IsFavorite?: boolean; Rating?: number | null };
}
export interface JellyfinLibrary { titles: JellyfinItem[]; episodes: JellyfinItem[] }

// The home network, or a private one like Tailscale
const isLocal = (host: string) => !host.includes('.') || /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(host) || /\.(local|lan|home)$/.test(host);

// "192.168.1.10:8096" or the address of any page of the server. Empty: not an address.
export function cleanAddress(value: string): string {
	const text = value.trim();
	// Obsidian and Node do not refuse the same addresses
	if (!text || /\s/.test(text)) return '';
	const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(text);
	try {
		const url = new URL(hasScheme ? text : `http://${text}`);
		if (!/^https?:$/.test(url.protocol) || !url.hostname) return '';
		// A password never leaves in clear on the internet, unless the user wrote http themselves
		const scheme = hasScheme ? url.protocol : isLocal(url.hostname) ? 'http:' : 'https:';
		return `${scheme}//${url.host}${url.pathname.replace(/\/web(\/.*)?$/, '').replace(/\/+$/, '')}`;
	} catch {
		return '';
	}
}

const typeOf = ({ Type }: JellyfinItem): MediaType | null => Type === 'Movie' ? 'Movie' : Type === 'Series' ? 'Series' : null;

function idsOf({ ProviderIds = {} }: JellyfinItem): { tmdbId: number | null; tvdbId: number | null; imdbId: string } {
	const id = (name: string) => toText(Object.entries(ProviderIds).find(([key]) => key.toLowerCase() === name)?.[1]);
	return { tmdbId: toNumber(id('tmdb')) || null, tvdbId: toNumber(id('tvdb')) || null, imdbId: toImdbId(id('imdb')) };
}

// The day each one was watched, without the ones ticked by hand
function watchedDays(items: JellyfinItem[]): Map<JellyfinItem, string | null> {
	const ticked = tickedTogether(items.map(item => Date.parse(item.UserData?.LastPlayedDate ?? '') || null));
	return new Map(items.map((item, i) => [item, ticked[i] ? null : toDay(item.UserData?.LastPlayedDate)]));
}

export interface JellyfinChoices {
	// What was never watched goes to the watchlist
	withUnseen: boolean;
	// Name of the list of the favourites. Empty: no list
	favorites: string;
	language: string;
}

export function readJellyfin({ titles, episodes }: JellyfinLibrary, { withUnseen, favorites, language }: JellyfinChoices): ImportedTitle[] {
	const played = new Map<string, JellyfinItem[]>();
	for (const episode of episodes) {
		if (episode.UserData?.Played && episode.SeriesId) played.set(episode.SeriesId, [...(played.get(episode.SeriesId) ?? []), episode]);
	}
	const filmDates = watchedDays(titles.filter(item => item.Type === 'Movie' && item.UserData?.Played));
	let position = 0;
	return withoutBulkDays(titles.flatMap(item => {
		const type = typeOf(item);
		if (!type || !toText(item.Name)) return [];
		const base = {
			type, isFromPlayer: true, title: toText(item.Name), original: toText(item.OriginalTitle), language, year: toNumber(item.ProductionYear), ...idsOf(item),
			rating: toRating(item.UserData?.Rating, 10),
			lists: favorites && item.UserData?.IsFavorite ? [{ name: favorites, position: position++ }] : [],
		};
		if (type === 'Movie') {
			if (!item.UserData?.Played) return withUnseen ? newTitle({ ...base, status: 'Watchlist' }) : [];
			const date = filmDates.get(item) ?? null;
			return newTitle({ ...base, isWatched: true, status: 'Watched', viewings: date ? [{ date, rating: null, comment: '' }] : [], markedOn: date ? null : toDay(item.UserData.LastPlayedDate) });
		}
		const dates = watchedDays(played.get(item.Id ?? '') ?? []);
		const seen = Array.from(dates).flatMap(([{ ParentIndexNumber: season, IndexNumber: first, IndexNumberEnd }, date]) => {
			if (season === undefined || season === null || !first) return [];
			// A wrong number of a file must not tick a whole season
			const last = Math.min(Math.max(IndexNumberEnd ?? first, first), first + 9);
			return Array.from({ length: last - first + 1 }, (_, i) => ({ season, number: first + i, ...(date ? { dates: [date] } : {}) }));
		});
		// All that is on the server is not all that was aired: the episodes decide if the show is finished
		if (seen.length > 0) return newTitle({ ...base, status: 'In Progress', episodes: seen });
		return withUnseen ? newTitle({ ...base, status: 'Watchlist' }) : [];
	}));
}

// Where each title of the server is: its page is found from a note
export function indexOf(titles: JellyfinItem[]): Map<string, string> {
	const index = new Map<string, string>();
	for (const item of titles) {
		const type = typeOf(item);
		const { tmdbId, imdbId } = idsOf(item);
		if (!type || !item.Id) continue;
		if (tmdbId !== null) index.set(mediaKey(type, tmdbId), item.Id);
		if (imdbId) index.set(imdbId, item.Id);
	}
	return index;
}

export interface HomeTitle { type: MediaType; tmdbId: number | null; imdbId?: string }
export const itemOf = (index: Map<string, string>, { type, tmdbId, imdbId }: HomeTitle): string | undefined =>
	(tmdbId === null ? undefined : index.get(mediaKey(type, tmdbId))) ?? (imdbId ? index.get(imdbId) : undefined);

export const pageUrl = ({ url, serverId, isOld }: JellyfinAccount, id: string) =>
	`${url}/web/${isOld ? '#!' : '#'}/details?id=${encodeURIComponent(id)}${serverId ? `&serverId=${encodeURIComponent(serverId)}` : ''}`;
