import type { Found } from './elsewhere';
import type { MediaType } from './media';
import { parseShared } from './sharedLink';

// A list as plain text, to send in any app and to paste back:
// Best thrillers
//
// 1. Heat (1995) – https://www.themoviedb.org/movie/949 – the best heist
export interface SharedItem {
	// Only another site has it
	elsewhere?: Found;
	title: string;
	year: string;
	// Without them, the title has to be found on TMDB
	type: MediaType | null;
	id: number | null;
	comment: string;
}
export interface SharedList { name: string; isRanked: boolean; items: SharedItem[] }

const MAX_ITEMS = 1000;
const MARKER = /^\s*(?:([-*+•])|(\d+)[.)])\s+/;
const URL = /https?:\/\/[^\s<>)\]]+/i;
// Only first in the line: after a title, a link is part of the comment
const WIKILINK = /^\s*\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/;
const LINK = /^\s*\[([^\]]*)\]\(<?(https?:\/\/[^\s<>)]+)>?\)/i;

export const titleUrl = (type: MediaType, id: number) => `https://www.themoviedb.org/${type === 'Movie' ? 'movie' : 'tv'}/${id}`;

// The number of a title, in an address of TMDB or in the name of a note
export function linkedTitle(link: string): { type: MediaType; id: number } | null {
	const note = /\(TMDB-(M|TV)(\d+)\)(?:\.md)?$/.exec(link);
	if (note) return { type: note[1] === 'M' ? 'Movie' : 'Series', id: Number(note[2]) };
	return /^https?:/i.test(link) ? parseShared(link).tmdb : null;
}

// This text comes from someone else: nothing in it may run, embed or link in a note
export function toPlainText(text: string): string {
	return text.replace(/<%|%>|%%|\{\{|\}\}/g, ' ').replace(/[`<>[\]|]/g, '').replace(/(^|\s)#+(?=\S)/g, '$1').replace(/\s+/g, ' ').trim();
}

const trimDashes = (text: string) => text.replace(/^[\s:–—-]+|[\s:–—-]+$/g, '');

export function writeShared({ name, isRanked, items }: SharedList): string {
	const lines = items.map(({ title, year, type, id, comment }, i) => [
		`${isRanked ? `${i + 1}.` : '-'} ${year ? `${title} (${year})` : title}`, type && id !== null ? titleUrl(type, id) : '', comment,
	].filter(Boolean).join(' – '));
	return `${name}\n\n${lines.join('\n')}\n`;
}

export function readItem(line: string): SharedItem | null {
	const text = line.replace(MARKER, '').replace(/\*\*|__/g, '');
	const wiki = WIKILINK.exec(text);
	const markdown = LINK.exec(text);
	const found = wiki ?? markdown ?? URL.exec(text);
	const link = wiki?.[1] ?? markdown?.[2] ?? found?.[0] ?? '';
	const named = wiki ? wiki[2] || (wiki[1] ?? '').split('/').pop()?.replace(/ \(TMDB-(?:M|TV)\d+\)$/, '') : markdown?.[1];
	const before = named ?? (found ? text.slice(0, found.index) : text);
	const after = found ? text.slice(found.index + found[0].length) : '';
	const dated = /^(.*?\S)\s*\(((?:18|19|20)\d{2})\)(.*)$/.exec(before);
	const title = toPlainText(trimDashes(dated?.[1] ?? before));
	const number = linkedTitle(link);
	if (!title && !number) return null;
	return { title: title.slice(0, 200), year: dated?.[2] ?? '', type: number?.type ?? null, id: number?.id ?? null, comment: toPlainText(trimDashes([dated?.[3], after].map(part => trimDashes(part ?? '')).filter(Boolean).join(' '))).slice(0, 500) };
}

// Several titles pasted where one was expected. A title and its link, as phones share them, are only one.
export function hasSeveralTitles(text: string): boolean {
	const { items } = parseSharedList(text, true);
	return items.length > (/https?:/i.test(text) && items.filter(({ id }) => id !== null).length < 2 ? 2 : 1);
}

// isTitles: the text is only titles to add, a first line on its own is one of them
export function parseSharedList(text: string, isTitles = false): SharedList {
	const lines = text.split(/\r?\n/);
	// The text of a whole note
	const end = lines[0]?.trim() === '---' ? lines.findIndex((line, i) => i > 0 && line.trim() === '---') : -1;
	if (end > 0) lines.splice(0, end + 1);
	const all = lines.map((line, i) => ({ line: line.trim(), isAlone: !lines[i + 1]?.trim() })).filter(({ line }) => line);
	const hasMarkers = all.some(({ line }) => MARKER.test(line));
	const isItem = (line: string) => MARKER.test(line) || (linkedTitle(URL.exec(line)?.[0] ?? '') !== null);
	const first = all[0];
	// With an empty line after each title, the first one is a title too
	const isSpaced = (isTitles || all.length > 2) && all.every(({ isAlone }) => isAlone);
	const hasName = first !== undefined && all.length > 1 && !isItem(first.line) && (hasMarkers || (first.isAlone && !isSpaced) || /^#|:$/.test(first.line));
	// Around a real list, the other lines are only chat
	const rows = all.slice(hasName ? 1 : 0).filter(({ line }) => !hasMarkers || isItem(line));
	const seen = new Set<string>();
	const items = rows.flatMap(({ line }) => readItem(line) ?? []).filter(({ title, year, type, id }) => {
		const key = id === null ? `${title.toLowerCase()} ${year}` : `${type} ${id}`;
		return !seen.has(key) && seen.add(key);
	}).slice(0, MAX_ITEMS);
	return {
		name: hasName ? toPlainText(first.line.replace(/\*\*|__/g, '').replace(/^#+\s*|:$/g, '')) : '',
		isRanked: rows.length > 0 && rows.every(({ line }) => MARKER.exec(line)?.[2] !== undefined),
		items,
	};
}
