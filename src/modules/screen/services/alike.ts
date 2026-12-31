import { discoverParams, fits, typesOf, type AlikeSearch } from '../domain/alike';
import type { MediaType } from '../domain/media';
import type SeenAndNotedPlugin from '../../../main';
import { runPool } from '../../../core/pool';
import type { Found, Idea } from './suggestions';
import type { SearchResult } from '../domain/searchResult';
import { TmdbError } from '../providers/tmdb';

const PAGES = 2;
// Looked at in detail, a few at a time, until there are enough of them
const STEP = 12;
const WANTED = 12;
const MOST = 60;
const KEYWORDS = 8;

// Titles close to the chosen ones, or only what the wishes say. "accepts" is what the details tell: length, platforms…
export async function findAlike(plugin: SeenAndNotedPlugin, search: AlikeSearch, accepts: (idea: Idea) => boolean, isCancelled: () => boolean): Promise<Idea[]> {
	const { tmdb, library, suggestions } = plugin;
	const found = new Map<string, Found>();
	const isSeed = ({ type, id }: SearchResult) => search.seeds.some(seed => seed.type === type && seed.id === id);
	const add = (title: SearchResult, similarTo: string) => {
		const known = library.find(title.type, title.id);
		// A title of the watchlist is a good answer
		if (isSeed(title) || (known && known.status !== 'Watchlist') || suggestions.isRefused(title.type, title.id) || !fits(title, search)) return;
		const key = `${title.type}-${title.id}`;
		const entry = found.get(key) ?? { title, similarTo: [] };
		if (similarTo && !entry.similarTo.includes(similarTo)) entry.similarTo.push(similarTo);
		found.set(key, entry);
	};

	const discover = async (type: MediaType, pages: number, keywords: number[] = [], similarTo = '') => {
		const params = discoverParams(type, search, keywords);
		if (params) (await tmdb.discover(type, params, pages)).forEach(title => add(title, similarTo));
	};
	const asks: (() => Promise<void>)[] = search.seeds.length === 0
		? typesOf(search).map(type => () => discover(type, PAGES))
		: search.seeds.map(seed => async () => {
			if (!search.type || search.type === seed.type) return (await tmdb.recommendations(seed.type, seed.id, PAGES)).forEach(title => add(title, seed.title));
			// TMDB only brings films close to a film. The themes they share lead to the shows.
			const keywords = (await tmdb.keywords(seed.type, seed.id)).slice(0, KEYWORDS);
			if (keywords.length > 0) await discover(search.type, 1, keywords, seed.title);
		});
	let isStopped = false;
	const { done, failed } = await runPool(asks, 4, ask => ask().catch((error: unknown) => {
		if (error instanceof TmdbError && ['offline', 'invalid-key', 'missing-key'].includes(error.code)) isStopped = true;
		throw error;
	}), () => isStopped || isCancelled());
	if (done === 0 && failed[0]) throw failed[0].error;

	// Close to several of the chosen titles first
	const sorted = (await suggestions.sorted(Array.from(found.values()))).sort((a, b) => b.similarTo.length - a.similarTo.length).slice(0, MOST);
	const ideas: Idea[] = [];
	for (let i = 0; i < sorted.length && ideas.length < WANTED && !isCancelled(); i += STEP) {
		const batch = await suggestions.describe(sorted.slice(i, i + STEP), isCancelled);
		ideas.push(...batch.filter(idea => (search.runtime === 0 || (idea.runtime !== null && idea.runtime < search.runtime)) && accepts(idea)));
	}
	const names = new Map(sorted.map(({ title, similarTo }) => [`${title.type}-${title.id}`, similarTo]));
	return ideas.map(idea => {
		const close = idea.page.kind === 'title' ? names.get(`${idea.page.type}-${idea.page.id}`) ?? [] : [];
		const others = idea.reasons.filter(({ kind }) => kind !== 'similar');
		const reasons = close.length > 0 ? [{ kind: 'close' as const, name: close.slice(0, 3).join(', ') }, ...others].slice(0, 2) : others;
		return { idea: { ...idea, reasons }, close: close.length };
	}).sort((a, b) => b.close - a.close || b.idea.score - a.idea.score).slice(0, WANTED).map(({ idea }) => idea);
}
