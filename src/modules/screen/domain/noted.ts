import type { Media } from './media';
import { mediaKey } from './media';
import { normalize } from './search';
import { readItem, type SharedItem } from './shareList';

// Titles written on the spot in any note: "Heat (1995) #to-watch" or "#to-watch Heat ; Ronin"
export const NOTED_TAGS: readonly string[] = ['to-watch', 'à-voir'];

// Empty: the usual ones, in both languages
export function notedTags(setting: string): readonly string[] {
	const tags = setting.split(/[,\s]+/).map(tag => tag.replace(/^#+/, '')).filter(Boolean);
	return tags.length > 0 ? tags : NOTED_TAGS;
}

const sameTag = (tag: string) => tag.replace(/^#/, '').normalize('NFC').toLowerCase();
export const isNotedTag = (tag: string, tags: readonly string[]) => tags.some(other => sameTag(other) === sameTag(tag));

const ANY_TAG = /(^|\s)(#[^\s#,;:.!?()[\]]+)/gu;
// A task that is done was watched or given up
const START = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[(.)\]\s+)?/;

export function readNoted(line: string, tags: readonly string[]): SharedItem[] {
	const start = START.exec(line);
	if (start?.[1] && start[1] !== ' ') return [];
	const text = line.slice(start?.[0].length ?? 0);
	const mark = Array.from(text.matchAll(ANY_TAG)).find(([, , tag = '']) => isNotedTag(tag, tags));
	if (!mark) return [];
	const clean = (part: string) => part.replace(ANY_TAG, '$1').replace(/^[\s:–—-]+|[\s:–—-]+$/g, '');
	const after = clean(text.slice(mark.index + mark[0].length));
	// A comma can be in a title: "Paris, Texas"
	return (after || clean(text.slice(0, mark.index))).split(/\s*;\s*/).flatMap(part => (part && readItem(part)) || []);
}

export function notedKey({ title, year, type, id }: Pick<SharedItem, 'title' | 'year' | 'type' | 'id'>): string {
	return type && id !== null ? mediaKey(type, id) : `${normalize(title)} ${year}`.trim();
}

export function isInLibrary({ title, year, type, id }: SharedItem, items: Media[]): boolean {
	if (type && id !== null) return items.some(media => media.type === type && media.tmdbId === id);
	const name = normalize(title);
	return items.some(media => (!year || media.year === Number(year)) && [media.title, media.originalTitle, media.latinTitle, ...media.aliases].some(other => other && normalize(other) === name));
}
