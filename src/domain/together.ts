import { mediaKey, type Media, type MediaType } from './media';
import { parseSharedList, readItem, titleUrl, toPlainText, type SharedItem } from './shareList';
import { rate, type Candidate, type Taste } from './taste';
import { normalize } from './text';

// What someone close wants to watch, has seen and likes. A note anyone can read, sent as a text or a file:
// - Heat (1995) – https://www.themoviedb.org/movie/949
// - Dune (2021) – https://www.themoviedb.org/movie/438631 – ✓ 4.5/5
export interface FriendTitle { title: string; year: string; type: MediaType | null; id: number | null; rating: number | null }
export interface FriendList { name: string; updated: string; watchlist: FriendTitle[]; seen: FriendTitle[]; taste: Taste | null }
export interface Words { watchlist: string; seen: string }

const MAX_TITLES = 5000;
// The strongest ones: a longer list would only add noise
const MAX_TASTES = 20;
const LINE = /^\s*(?:[-*+•]|\d+[.)])\s+/;
// Ours, at the end of a line
const SEEN = /\s*(?:–\s*)?✓(?:\s*(\d(?:\.\d+)?)\/5)?\s*$/;
const RATING = /(?:^|\s)(\d{1,3}(?:[.,]\d+)?)\s*\/\s*(5|10|20|100)(?!\d)/;
const TASTE = /^(genre|director|actor) (.+) ([+-]?\d(?:\.\d+)?)$/;
const KINDS = { genre: 'genres', director: 'directors', actor: 'actors' } as const;

const tasteLines = (taste: Taste): string[] => (Object.keys(KINDS) as (keyof typeof KINDS)[]).flatMap(kind =>
	Array.from(taste[KINDS[kind]]).filter(([, value]) => Math.abs(value) >= 0.1).sort(([, a], [, b]) => Math.abs(b) - Math.abs(a)).slice(0, MAX_TASTES)
		.map(([name, value]) => `${kind} ${toPlainText(name)} ${value > 0 ? '+' : ''}${value.toFixed(2)}`));

export function writeFriend({ name, updated, watchlist, seen, taste }: FriendList, words: Words): string {
	const line = ({ title, year, type, id, rating }: FriendTitle, isSeen: boolean) => [
		`- ${year ? `${toPlainText(title)} (${year})` : toPlainText(title)}`, type && id !== null ? titleUrl(type, id) : '', isSeen ? `✓${rating === null ? '' : ` ${Math.round(rating * 100) / 100}/5`}` : '',
	].filter(Boolean).join(' – ');
	const part = (heading: string, titles: FriendTitle[], isSeen: boolean) => titles.length > 0 ? `\n## ${heading}\n\n${titles.map(title => line(title, isSeen)).join('\n')}\n` : '';
	const likes = taste ? tasteLines(taste) : [];
	const properties = [
		'seen-and-noted: friend', `name: ${JSON.stringify(toPlainText(name))}`, `updated: ${updated}`,
		...(taste && likes.length > 0 ? [`mean: ${taste.mean.toFixed(2)}`, 'tastes:', ...likes.map(like => `  - ${JSON.stringify(like)}`)] : []),
	];
	return `---\n${properties.join('\n')}\n---\n${part(words.watchlist, watchlist, false)}${part(words.seen, seen, true)}`;
}

function readTaste(properties: Record<string, unknown>): Taste | null {
	const taste: Taste = { mean: Math.min(5, Math.max(0.5, Number(properties['mean']) || 3)), genres: new Map(), directors: new Map(), actors: new Map() };
	if (!Array.isArray(properties['tastes'])) return null;
	for (const like of properties['tastes'].slice(0, MAX_TASTES * 3)) {
		const [, kind, name, value] = typeof like === 'string' ? TASTE.exec(like.trim()) ?? [] : [];
		if (kind && name) taste[KINDS[kind as keyof typeof KINDS]].set(normalize(name), Math.max(-4, Math.min(4, Number(value))));
	}
	return taste.genres.size + taste.directors.size + taste.actors.size > 0 ? taste : null;
}

// Any list works: from another app, the titles are the ones they want to watch, unless they have a rating
export function readFriend(text: string, properties: Record<string, unknown> = {}): FriendList {
	const lines = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').split(/\r?\n/);
	const marked = lines.filter(line => LINE.test(line));
	const items = marked.length > 0 ? marked.slice(0, MAX_TITLES).flatMap(line => {
		const seen = SEEN.exec(line);
		const item = readItem(seen ? line.slice(0, seen.index) : line);
		return item ? [seen ? { ...item, comment: `✓ ${seen[1] ? `${seen[1]}/5` : ''}` } : item] : [];
	}) : parseSharedList(lines.join('\n'), true).items;
	const found = new Map<string, { title: FriendTitle; isSeen: boolean }>();
	for (const item of items) {
		const mark = RATING.exec(item.comment);
		const rating = mark ? Number(mark[1]?.replace(',', '.')) / Number(mark[2]) * 5 : null;
		const isRated = rating !== null && rating > 0 && rating <= 5;
		const isSeen = isRated || item.comment.includes('✓');
		const key = titleKey(item);
		if (!found.get(key)?.isSeen) found.set(key, { title: { title: item.title, year: item.year, type: item.type, id: item.id, rating: isRated ? rating : null }, isSeen });
	}
	const all = Array.from(found.values());
	const { name, updated } = properties;
	return {
		name: typeof name === 'string' ? toPlainText(name).slice(0, 60) : '',
		updated: typeof updated === 'string' && /^\d{4}-\d{2}-\d{2}/.test(updated) ? updated.slice(0, 10) : '',
		watchlist: all.filter(({ isSeen }) => !isSeen).map(({ title }) => title), seen: all.filter(({ isSeen }) => isSeen).map(({ title }) => title), taste: readTaste(properties),
	};
}

const nameKey = (title: string, year: string | number | null) => `${normalize(title)}|${year ?? ''}`;
const titleKey = ({ type, id, title, year }: Pick<SharedItem, 'type' | 'id' | 'title' | 'year'>) => type && id !== null ? mediaKey(type, id) : nameKey(title, year);

type Known = Pick<Media, 'type' | 'tmdbId' | 'title' | 'originalTitle' | 'year'>;

// What they say about one title
export class FriendIndex {
	private readonly wanted: Map<string, FriendTitle>;
	private readonly seen: Map<string, FriendTitle>;

	constructor(readonly friend: FriendList) {
		const index = (titles: FriendTitle[]) => new Map(titles.map(title => [titleKey(title), title]));
		this.wanted = index(friend.watchlist);
		this.seen = index(friend.seen);
	}

	private find(titles: Map<string, FriendTitle>, { type, tmdbId, title, originalTitle, year }: Known): FriendTitle | undefined {
		return (tmdbId === null ? undefined : titles.get(mediaKey(type, tmdbId))) ?? titles.get(nameKey(title, year)) ?? titles.get(nameKey(originalTitle, year));
	}

	wants(media: Known): boolean {
		return !this.hasSeen(media) && this.find(this.wanted, media) !== undefined;
	}

	hasSeen(media: Known): boolean {
		return this.find(this.seen, media) !== undefined;
	}

	// Their own rating, else what they should think of it. null: nothing says it.
	score(media: Known & Omit<Candidate, 'similarTo'>, genreKey: (name: string) => string): number | null {
		const { taste } = this.friend;
		const rating = this.find(this.seen, media)?.rating;
		if (rating) return rating;
		const guess = taste ? rate({ ...media, similarTo: [] }, taste, genreKey).score : null;
		return this.wants(media) ? withWish(guess ?? 3.5) : guess;
	}
}

// Chosen for later: worth more than what the tastes say
export const withWish = (score: number) => Math.min(5, score + 0.5);

// Nobody should be bored: the least happy one counts as much as all of them
export function scoreTogether(scores: readonly number[]): number {
	return scores.length === 0 ? 0 : (Math.min(...scores) + scores.reduce((sum, score) => sum + score, 0) / scores.length) / 2;
}
