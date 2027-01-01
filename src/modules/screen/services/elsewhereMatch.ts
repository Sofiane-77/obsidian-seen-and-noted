import { surest, withoutSeason, isAnimeSource, type Found as Elsewhere } from '../domain/elsewhere';
import { namesakes, simplify } from '../domain/imports';
import { type ImportedTitle } from '../domain/importedTitle';
import { addMatch, placeEpisodes, type Match, type MatchResult } from './importer';
import type { ScreenModule } from '../module';
import type { Progress } from './bulkRunner';
import { runPool } from '../../../core/pool';
import type { SearchResult } from '../domain/searchResult';

// More than that, only when the user asks: these sites are free and not made for a whole library
export const ON_ITS_OWN = 40;
const AT_ONCE = 2;
// TVmaze takes 20 questions every 10 seconds
const PACE = 2000;
const SHORTEST = 3;

export const searchesElsewhere = (plugin: ScreenModule) => plugin.shows('searchElsewhere') && plugin.elsewhere.sources().length > 0;

// Only a title with a name. One with a number of IMDb that TMDB does not know is another one than its namesakes.
export const canBeElsewhere = ({ title, imdbId, tmdbId, maybeEpisode, elsewhere }: ImportedTitle) =>
	title.trim().length >= SHORTEST && !imdbId && tmdbId === null && !maybeEpisode && !elsewhere;

// isChecked: the user sees each line before it is added. A typo is then allowed, like a title that only the other site has.
export async function findElsewhere(plugin: ScreenModule, title: ImportedTitle, isChecked: boolean): Promise<{ found: Elsewhere | null; result: SearchResult | null } | null> {
	const names = [title.title, title.original].filter((name, i, all) => name && all.findIndex(other => simplify(other) === simplify(name)) === i);
	// What was seen of one season is not the whole show
	if (!isChecked && names.some(name => withoutSeason(name) !== name)) return null;
	const types = title.type ? [title.type] : ['Movie', 'Series'] as const;
	// TMDB has this very name: the user was asked because there are several, no other site can tell which
	for (const name of names) for (const type of types) if (namesakes(await plugin.tmdb.candidates(name, null, type), name).length > 0) return null;
	const year = title.year === null ? '' : String(title.year);
	for (const name of names) {
		const { results } = await plugin.elsewhere.search(year ? `${name} (${year})` : name, result => !title.type || result.type === title.type);
		const known = results.filter(({ found, result }) => !title.type || (result ?? found)?.type === title.type);
		const best = surest(withoutSeason(name), year, known, isChecked);
		if (!best || (!best.result && !isChecked)) continue;
		// Kitsu and AniList have one title for each season
		if (!isChecked && best.found && isAnimeSource(best.found.source) && (await plugin.elsewhere.onTmdb(best.found, null, true))?.id !== best.result?.id) continue;
		return best;
	}
	return null;
}

// The titles that TMDB did not find. The ones that are sure join the others, each with a word to say so.
export async function matchElsewhere(plugin: ScreenModule, all: MatchResult, progress: Progress): Promise<MatchResult> {
	const asked = all.notFound.filter(canBeElsewhere);
	const matches = new Map<string, Match>(all.matches);
	const done = new Set<ImportedTitle>();
	const pace = asked.length > ON_ITS_OWN ? PACE : 0;
	let count = 0;
	await runPool(asked, AT_ONCE, async title => {
		const start = Date.now();
		try {
			const best = await findElsewhere(plugin, title, false);
			if (!best?.result) return;
			const { type, id, title: name, year } = best.result;
			const found: Match = { type, id, title, taken: { title: name, year, line: title } };
			const single = new Map<string, Match>();
			addMatch(single, found);
			for (const match of single.values()) {
				await placeEpisodes(plugin, match);
				addMatch(matches, match);
			}
			done.add(title);
		} finally {
			progress.update(++count, asked.length);
			const left = pace - (Date.now() - start);
			if (left > 0 && count < asked.length && !progress.isCancelled()) await new Promise(resolve => window.setTimeout(resolve, left));
		}
	}, progress.isCancelled);
	// A site or TMDB that does not answer: the title stays in the list, to choose by hand
	return { ...all, matches, notFound: all.notFound.filter(title => !done.has(title)), isSearched: !progress.isCancelled() };
}
