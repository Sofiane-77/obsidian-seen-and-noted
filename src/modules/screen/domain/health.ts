import { KEPT_PROPERTIES } from './keptDetails';
import { simplify, type Candidate } from './imports';
import { mediaKey, type Media } from './media';
import { toList, toText, type Frontmatter } from './frontmatter';
import { tmdbProperties, detailsTitle, type TmdbDetails } from './properties';
import { isTmdbImage } from './poster';

const DAY = 24 * 60 * 60 * 1000;
// Under this number of votes, almost nobody has seen it
const FEW_VOTES = 10;
// Another film with the same title is suspicious when it is this much better known
const KNOWN_VOTES = 300;
const KNOWN_RATIO = 20;

export function findDuplicates(items: Media[]): Media[][] {
	const groups = new Map<string, Media[]>();
	for (const media of items) {
		const key = media.tmdbId === null ? `${media.type} ${simplify(media.title)} ${media.year}` : mediaKey(media.type, media.tmdbId);
		groups.set(key, [...(groups.get(key) ?? []), media]);
	}
	// One note has its number and the other does not: the same title and the same year tell
	const sameAs = new Map<string, Set<string>>();
	const nameKeys = (media: Media) => media.year === null ? [] : [media.title, media.originalTitle, ...media.aliases].map(simplify).filter(Boolean).map(title => `${media.type} ${title} ${media.year}`);
	for (const media of items) {
		if (media.tmdbId === null) continue;
		for (const name of nameKeys(media)) sameAs.set(name, (sameAs.get(name) ?? new Set()).add(mediaKey(media.type, media.tmdbId)));
	}
	for (const [key, group] of Array.from(groups)) {
		const [first] = group;
		if (!first || first.tmdbId !== null) continue;
		const found = new Set(nameKeys(first).flatMap(name => Array.from(sameAs.get(name) ?? [])));
		// Two movies of that year share the title: only the user knows which one
		const [only] = found;
		if (found.size !== 1 || !only) continue;
		groups.set(only, [...(groups.get(only) ?? []), ...group]);
		groups.delete(key);
	}
	return Array.from(groups.values()).filter(group => group.length > 1);
}

export type Gap = 'poster' | 'overview' | 'genres' | 'releaseDate';

export function findGaps(media: Media, isHidden: (name: string) => boolean = () => false): Gap[] {
	const names = { poster: 'Poster', overview: 'overview', genres: 'Genre', releaseDate: media.type === 'Movie' ? 'release_date' : 'First Air Date' };
	return (['poster', 'overview', 'genres', 'releaseDate'] as const).filter(name => !media[name]?.length && !isHidden(names[name]));
}

export interface Suspicion {
	reason: 'homonym' | 'unknown' | 'early' | 'gone';
	votes: number | null;
	// First viewing, when it comes before the release
	seenOn: string | null;
	better: Candidate | null;
}

// Seen well before it came out: festivals and previews are a few weeks early at most
export function seenTooEarly(media: Media): string | null {
	const first = media.watched[0];
	return first && media.releaseDate && Date.parse(media.releaseDate) - Date.parse(first) > 60 * DAY ? first : null;
}

export function findSuspicion(media: Media, candidates: Candidate[], votes: number | null, today: string): Suspicion | null {
	const seenOn = seenTooEarly(media);
	const names = [media.title, media.originalTitle, ...media.aliases].map(simplify).filter(Boolean);
	const better = candidates
		.filter(({ id, title, originalTitle }) => id !== media.tmdbId && [title, originalTitle].some(name => names.includes(simplify(name))))
		.filter(candidate => votes !== null && candidate.votes >= Math.max(KNOWN_VOTES, votes * KNOWN_RATIO))
		.sort((a, b) => b.votes - a.votes)[0] ?? null;
	if (better) return { reason: 'homonym', votes, seenOn, better };
	if (seenOn) return { reason: 'early', votes, seenOn, better };
	// Nobody has voted yet for what has just come out
	const isRecent = media.releaseDate !== null && Date.parse(today) - Date.parse(media.releaseDate) < 180 * DAY;
	return votes !== null && votes < FEW_VOTES && !isRecent ? { reason: 'unknown', votes, seenOn, better } : null;
}

// The note keeps what the user wrote (rating, status, dates) and describes the right title
export function replaceChanges(current: Frontmatter, media: Media, details: TmdbDetails, language: string, country: string): Frontmatter {
	const title = detailsTitle(details);
	const original = details.original_title || details.original_name || '';
	const old = [media.title, media.originalTitle].map(simplify);
	const kept = toList(current['aliases']).filter(alias => !old.includes(simplify(alias)));
	const aliases = Array.from(new Set([...kept, original])).filter(alias => alias && alias !== title);
	return {
		Title: title,
		'TMDB ID': details.id,
		...(aliases.length > 0 || 'aliases' in current ? { aliases } : {}),
		// The ones of the wrong title must not stay
		...Object.fromEntries(['latin_title', 'Writer', 'imdb_id', 'age_rating', 'saga_number', 'network', ...Object.values(KEPT_PROPERTIES)].filter(name => name in current).map(name => [name, ''])),
		// It came from another site
		...('found_on' in current ? { found_on: undefined } : {}),
		// An image of the user stays
		...(isTmdbImage(media.banner) ? { banner: undefined, banner_position: undefined } : {}),
		...tmdbProperties(media.type, details, language, country),
	};
}

// Only the properties that are still empty
export function fillGaps(current: Frontmatter, media: Media, details: TmdbDetails, language: string, country: string): Frontmatter {
	return Object.fromEntries(Object.entries(tmdbProperties(media.type, details, language, country))
		.filter(([name, value]) => !toText(current[name]) && !toList(current[name]).length && toText(value)));
}
