import { describe, expect, it } from 'vitest';
import { ageOf, ageRating, isForAge } from '../src/modules/screen/domain/ageRating';
import { cleanAddress, indexOf, itemOf, pageUrl, readJellyfin, type JellyfinItem } from '../src/modules/screen/domain/jellyfin';
import { newNoteProperties, refreshChanges, tmdbProperties } from '../src/modules/screen/domain/properties';
import { sortKeys, withMoved } from '../src/modules/screen/domain/propertyMap';
import { USUAL_ORDER, PROPERTIES, noteMap } from '../src/modules/screen/domain/noteProperties';
import { parseSearch } from '../src/modules/screen/domain/search';
import { JellyfinClient, type HttpRequest } from '../src/modules/screen/providers/jellyfin';
import { media } from './helpers';
import { utc } from './support/clock';

const film = (...marks: [string, string, number][]) => ({ id: 1, title: 'X', release_dates: { results: marks.map(([iso_3166_1, certification, type]) => ({ iso_3166_1, release_dates: [{ certification, type }] })) } });

describe('age rating', () => {
	it('reads the marks of each country', () => {
		expect([['PG-13', 'US'], ['TV-MA', 'US'], ['U', 'FR'], ['12A', 'GB'], ['A', 'IN'], ['A', 'ES'], ['MA15+', 'AU'], ['M/12', 'PT'], ['NR', 'US'], ['', 'FR'], ['A', 'XX']].map(([mark = '', country = '']) => ageOf(mark, country)))
			.toEqual([13, 17, 0, 12, 18, 0, 15, 12, null, null, null]);
	});
	it('takes the country of the user, then another one', () => {
		expect(ageRating(film(['US', 'R', 3], ['FR', '12', 3]), 'FR')).toEqual({ age: 12, mark: '12', country: 'FR' });
		expect(ageRating(film(['US', 'R', 3], ['FR', '', 3]), 'FR')).toEqual({ age: 17, mark: 'R', country: 'US' });
		expect(ageRating({ content_ratings: { results: [{ iso_3166_1: 'FR', rating: '16' }] } }, 'FR')?.age).toBe(16);
		expect(ageRating({}, 'FR')).toBeNull();
	});
	it('prefers the theaters', () => {
		const release_dates = { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: '16', type: 5 }, { certification: '12', type: 3 }] }] };
		expect(ageRating({ release_dates }, 'FR')?.age).toBe(12);
	});
	it('goes in the note only when it is known, even for everyone', () => {
		expect(tmdbProperties('Movie', film(['FR', 'U', 3]), 'fr-FR', 'FR')).toMatchObject({ age_rating: 0 });
		expect(tmdbProperties('Movie', film(), 'fr-FR', 'FR')).not.toHaveProperty('age_rating');
		const options = { language: 'fr-FR', country: 'FR', translateTitle: true };
		expect(refreshChanges({ age_rating: 12 }, 'Movie', film(['FR', 'U', 3]), options)['age_rating']).toBe(0);
		expect(refreshChanges({ age_rating: 12 }, 'Movie', film(), options)).not.toHaveProperty('age_rating');
	});
	it('never lets an unknown age through', () => {
		expect([isForAge(null, 16), isForAge(undefined, 16), isForAge(0, 0), isForAge(12, 10)]).toEqual([false, false, true, false]);
		expect([12, 16, null].map(age => parseSearch('âge:<=12')(media(age === null ? {} : { age_rating: age })))).toEqual([true, false, false]);
	});
});

describe('order of the properties', () => {
	const map = (propertyOrder: string[], more = {}) => noteMap({ propertyOrder, propertyNames: {}, formerNames: {}, hiddenProperties: [], listFormat: 'text', ...more });
	it('knows every property', () => {
		expect([...USUAL_ORDER].sort()).toEqual([...PROPERTIES.map(({ name }) => name), 'aliases', 'tags'].sort());
		const made = Object.keys(newNoteProperties('Movie', { ...film(['FR', 'U', 3]), imdb_id: 'tt0113277' }, { status: 'Watched', rating: 4, watched: [] }, 'fr-FR', 'FR'));
		expect(USUAL_ORDER.filter(name => made.includes(name))).toEqual(made);
	});
	it('changes nothing until it is chosen', () => {
		expect(map([]).order({ Genre: 'x', Title: 'Heat' })).toBeNull();
	});
	it('puts renamed properties in their place and the ones of the user at the end', () => {
		const raw = { mine: 1, Genre: 'x', Titre: 'Heat', tags: ['a'] };
		const order = map(['tags', ...USUAL_ORDER.filter(name => name !== 'tags')], { propertyNames: { Title: 'Titre' } }).order(raw);
		expect(order).toEqual(['tags', 'Titre', 'Genre', 'mine']);
		sortKeys(raw, order ?? []);
		expect(Object.keys(raw)).toEqual(order);
		expect(raw.mine).toBe(1);
	});
	it('leaves the hidden ones where they are', () => {
		expect(withMoved(['a', 'b', 'c', 'd'], ['d', 'a', 'c'])).toEqual(['d', 'b', 'a', 'c']);
	});
});

const heat: JellyfinItem = { Id: 'h', Name: 'Heat', Type: 'Movie', ProductionYear: 1995, ProviderIds: { Tmdb: '949', Imdb: 'tt0113277' }, UserData: { Played: true, LastPlayedDate: utc('2026-03-04T12:00'), IsFavorite: true } };
const ran: JellyfinItem = { Id: 'r', Name: 'Ran', Type: 'Movie', ProviderIds: {}, UserData: { Played: false } };
const fargo: JellyfinItem = { Id: 'f', Name: 'Fargo', Type: 'Series', ProviderIds: { Tvdb: '269613' }, UserData: { Played: true } };
const episode = (number: number, time: string, more: JellyfinItem = {}): JellyfinItem => ({ Type: 'Episode', SeriesId: 'f', ParentIndexNumber: 1, IndexNumber: number, UserData: { Played: true, LastPlayedDate: utc(`2026-05-0${number}T${time}`) }, ...more });
const choices = { withUnseen: false, favorites: '', language: 'fr-FR' };

describe('Jellyfin', () => {
	it('understands an address', () => {
		expect(['192.168.1.10:8096', 'nas:8096/', 'https://films.example.com/web/#/home', 'http://example.com/jellyfin/web/index.html', 'films.example.com', '8.8.8.8:8096', 'ftp://x', '', 'a b'].map(cleanAddress))
			.toEqual(['http://192.168.1.10:8096', 'http://nas:8096', 'https://films.example.com', 'http://example.com/jellyfin', 'https://films.example.com', 'https://8.8.8.8:8096', '', '', '']);
	});
	it('reads what was seen', () => {
		const titles = readJellyfin({ titles: [heat, ran, fargo], episodes: [episode(1, '20:00:00'), episode(2, '20:00:00', { IndexNumberEnd: 3 }), episode(4, '20:00:00', { UserData: { Played: false } })] }, choices);
		expect(titles).toMatchObject([
			{ type: 'Movie', tmdbId: 949, imdbId: 'tt0113277', isWatched: true, viewings: [{ date: '2026-03-04' }], lists: [] },
			{ type: 'Series', tvdbId: 269613, isWatched: false, status: 'In Progress', episodes: [{ season: 1, number: 1, dates: ['2026-05-01'] }, { season: 1, number: 2 }, { season: 1, number: 3 }] },
		]);
	});
	it('adds the rest and the favourites when asked', () => {
		const titles = readJellyfin({ titles: [heat, ran, fargo], episodes: [] }, { ...choices, withUnseen: true, favorites: 'Fav' });
		expect(titles.map(({ status }) => status)).toEqual(['Watched', 'Watchlist', 'Watchlist']);
		expect(titles[0]?.lists).toEqual([{ name: 'Fav', position: 0 }]);
	});
	it('does not date what was ticked in one go', () => {
		const ticked = (time: string): JellyfinItem => ({ ...heat, UserData: { Played: true, LastPlayedDate: utc(`2026-03-04T12:${time}`) } });
		const titles = readJellyfin({ titles: [ticked('00:00'), ticked('00:09'), ticked('50:00')], episodes: [] }, choices);
		expect(titles.map(({ viewings, markedOn }) => [viewings.length, markedOn])).toEqual([[0, '2026-03-04'], [0, '2026-03-04'], [1, '2026-03-04']]);
	});
	it('finds a title at home', () => {
		const index = indexOf([heat, ran]);
		expect([itemOf(index, { type: 'Movie', tmdbId: 949 }), itemOf(index, { type: 'Series', tmdbId: 949 }), itemOf(index, { type: 'Movie', tmdbId: null, imdbId: 'tt0113277' })]).toEqual(['h', undefined, 'h']);
		const account = { url: 'http://nas:8096', user: 'u', userName: 'n', serverId: 's', serverName: 'NAS', isOld: false };
		expect([pageUrl(account, 'h'), pageUrl({ ...account, isOld: true }, 'h')]).toEqual(['http://nas:8096/web/#/details?id=h&serverId=s', 'http://nas:8096/web/#!/details?id=h&serverId=s']);
	});

	const account = { url: 'http://nas:8096', user: 'u', userName: 'n', serverId: 's', serverName: 'NAS', isOld: false };
	const client = (answers: (request: HttpRequest) => { status: number; json: unknown } | Error, isIn = true) => {
		const sent: HttpRequest[] = [];
		return { sent, client: new JellyfinClient(async request => {
			sent.push(request);
			const answer = answers(request);
			if (answer instanceof Error) throw answer;
			return { headers: {}, ...answer };
		}, () => isIn ? { account, token: 'tok"en' } : null, '0.1.0') };
	};
	it('connects and never puts the password or the token in an address', async () => {
		const { client: jellyfin, sent } = client(({ url }) => ({ status: 200, json: url.endsWith('Public') ? { Version: '10.8.13', Id: 's', ServerName: 'NAS' } : { AccessToken: 'tok', User: { Id: 'u', Name: 'Me' } } }));
		expect(await jellyfin.connect('nas:8096', 'me', 'secret')).toEqual({ token: 'tok', account: { ...account, userName: 'Me', isOld: true } });
		expect(sent.map(({ url }) => url).join()).not.toContain('secret');
		expect(JSON.parse(sent[1]?.body ?? '')).toEqual({ Username: 'me', Pw: 'secret' });
	});
	it('says what is wrong', async () => {
		const code = (answer: { status: number; json: unknown } | Error) => client(({ url }) => url.endsWith('Public') && !(answer instanceof Error) && answer.status === 401 ? { status: 200, json: { Version: '10.10.0' } } : answer).client.connect('nas', 'me', '').catch((error: { code: string }) => error.code);
		expect(await Promise.all([code(new Error()), code({ status: 401, json: null }), code({ status: 200, json: null })])).toEqual(['offline', 'wrong-login', 'not-jellyfin']);
		await expect(client(() => ({ status: 401, json: null })).client.library()).rejects.toMatchObject({ code: 'expired' });
	});
	it('reads every page', async () => {
		const { client: jellyfin, sent } = client(({ url }) => {
			const start = Number(new URL(url).searchParams.get('startIndex'));
			return { status: 200, json: url.includes('Episode') ? { Items: [], TotalRecordCount: 0 } : { Items: Array.from({ length: start === 0 ? 500 : 20 }, (_, i) => ({ Id: String(start + i), Name: 'x', Type: 'Movie' })), TotalRecordCount: 520 } };
		});
		expect((await jellyfin.library())?.titles).toHaveLength(520);
		expect(sent).toHaveLength(3);
		expect(sent[0]?.headers['Authorization']).toBe('MediaBrowser Token="tok%22en"');
		// Already known: the server is not asked again
		await jellyfin.titles();
		expect(sent).toHaveLength(3);
	});
});
