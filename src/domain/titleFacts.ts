import { mediaKey, type Media } from './media';
import { normalize } from './search';
import { isSeen } from './stats';

export type TitleFact =
	| { kind: 'director'; name: string; count: number; average: number | null }
	| { kind: 'actor'; name: string; count: number }
	| { kind: 'language'; code: string; count: number }
	| { kind: 'firstLanguage'; code: string }
	| { kind: 'year'; year: number; count: number }
	| { kind: 'longer' | 'shorter'; share: number }
	| { kind: 'waiting'; days: number };

const MIN_TITLES = 2;
// Under these, a comparison says nothing
const MIN_FILMS = 10;
const MIN_SHARE = 75;
const MIN_WAIT = 30;

export interface FactOptions {
	// Of the user: a film in it is nothing special
	language: string;
	// Since the title was added, when it waits in the watchlist
	waiting: number | null;
}

// What the library says about a title, the most personal first. Nothing is asked to a site.
export function titleFacts(media: Media, items: Media[], { language, waiting }: FactOptions): TitleFact[] {
	const key = ({ type, tmdbId, path }: Media) => tmdbId === null ? path : mediaKey(type, tmdbId);
	const seen = items.filter(other => isSeen(other) && key(other) !== key(media));
	const facts: TitleFact[] = [];
	const by = (names: (other: Media) => string[], name: string) => {
		const wanted = normalize(name);
		return seen.filter(other => names(other).some(known => normalize(known) === wanted));
	};

	for (const name of media.directors) {
		const theirs = by(({ directors }) => directors, name);
		if (theirs.length === 0) continue;
		const ratings = theirs.flatMap(({ rating }) => rating === null ? [] : [rating]);
		facts.push({ kind: 'director', name, count: theirs.length, average: ratings.length > 0 ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null });
	}
	const actors = media.cast.filter(name => !media.directors.includes(name)).map(name => ({ name, count: by(({ cast }) => cast, name).length }));
	const actor = actors.reduce<typeof actors[number] | null>((best, one) => one.count > (best?.count ?? 0) ? one : best, null);
	if (actor && actor.count >= MIN_TITLES) facts.push({ kind: 'actor', ...actor });

	if (media.status === 'Watchlist' && media.watched.length === 0 && waiting !== null && waiting >= MIN_WAIT) facts.push({ kind: 'waiting', days: waiting });

	const code = media.language.toLowerCase();
	// "xx": without words
	if (code && code !== 'xx' && code !== 'en' && !language.toLowerCase().startsWith(code)) {
		const count = seen.filter(other => other.language.toLowerCase() === code).length;
		if (count > 0) facts.push({ kind: 'language', code, count });
		else if (seen.filter(other => other.language).length >= MIN_FILMS) facts.push({ kind: 'firstLanguage', code });
	}
	if (media.type === 'Movie' && media.runtime) {
		const { runtime } = media;
		const lengths = seen.flatMap(other => other.type === 'Movie' && other.runtime ? [other.runtime] : []);
		const share = (matches: (length: number) => boolean) => Math.floor(100 * lengths.filter(matches).length / lengths.length);
		if (lengths.length >= MIN_FILMS) {
			const longer = share(length => length < runtime);
			const shorter = share(length => length > runtime);
			if (longer >= MIN_SHARE) facts.push({ kind: 'longer', share: longer });
			else if (shorter >= MIN_SHARE) facts.push({ kind: 'shorter', share: shorter });
		}
	}
	if (media.year !== null) {
		const count = seen.filter(({ year }) => year === media.year).length;
		if (count >= MIN_TITLES) facts.push({ kind: 'year', year: media.year, count });
	}
	return facts;
}
