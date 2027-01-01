import type { Frontmatter } from './frontmatter';

// Lines of "episode_notes", written like the ones of "watch_notes":
// S1 · 4/5 · Slow start
// S1E3 · 5/5
export interface EpisodeNote {
	season: number;
	// null: the whole season
	number: number | null;
	rating: number | null;
	comment: string;
}

const NOTE = /^S(\d+)(?:E(\d+))?(?:\s*·\s*(\d(?:[.,]\d{1,3})?)\/5)?(?:\s*·\s*([\s\S]*))?$/i;

export const episodeKey = ({ season, number }: Pick<EpisodeNote, 'season' | 'number'>) => `S${season}${number === null ? '' : `E${number}`}`;

function parseLine(line: unknown): EpisodeNote | null {
	const match = typeof line === 'string' ? NOTE.exec(line.trim()) : null;
	if (!match) return null;
	const rating = match[3] ? Number(match[3].replace(',', '.')) : null;
	return {
		season: Number(match[1]),
		number: match[2] ? Number(match[2]) : null,
		rating: rating !== null && rating >= 0.5 && rating <= 5 ? rating : null,
		comment: match[4]?.trim() ?? '',
	};
}

const linesOf = (value: unknown): unknown[] => Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value];

export function parseEpisodeNotes(value: unknown): Map<string, EpisodeNote> {
	return new Map(linesOf(value).map(parseLine).filter((note): note is EpisodeNote => note !== null).map(note => [episodeKey(note), note]));
}

// Adds or replaces these notes. An empty one is removed. Lines written by hand that mean nothing here are kept.
export function episodeNoteProperties(current: Frontmatter, changes: EpisodeNote[]): Frontmatter {
	const notes = parseEpisodeNotes(current['episode_notes']);
	for (const note of changes) {
		const comment = note.comment.replace(/\s+/g, ' ').trim();
		if (note.rating === null && !comment) notes.delete(episodeKey(note));
		else notes.set(episodeKey(note), { ...note, comment });
	}
	const others = linesOf(current['episode_notes']).filter(line => !parseLine(line));
	const lines = Array.from(notes.values()).sort((a, b) => a.season - b.season || (a.number ?? 0) - (b.number ?? 0))
		.map(note => [episodeKey(note), note.rating === null ? '' : `${note.rating}/5`, note.comment].filter(Boolean).join(' · '));
	return lines.length + others.length > 0 || 'episode_notes' in current ? { episode_notes: [...lines, ...others] } : {};
}

const mean = (values: number[]) => values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : null;

// The rating given to the season, else the average of its episodes
export function seasonRating(notes: Map<string, EpisodeNote>, season: number): { rating: number; isAverage: boolean } | null {
	const own = notes.get(episodeKey({ season, number: null }))?.rating ?? null;
	if (own !== null) return { rating: own, isAverage: false };
	const average = mean(Array.from(notes.values()).flatMap(note => note.season === season && note.number !== null && note.rating !== null ? [note.rating] : []));
	return average === null ? null : { rating: average, isAverage: true };
}

// Every season weighs the same, specials are left out
export function showAverage(notes: Map<string, EpisodeNote>): number | null {
	const seasons = Array.from(new Set(Array.from(notes.values(), ({ season }) => season))).filter(season => season > 0);
	return mean(seasons.flatMap(season => seasonRating(notes, season)?.rating ?? []));
}
