import { linkedTitle } from './shareList';

// A list is a note: any text, and one line per title with a link to its note.
// 1. [[Heat (TMDB-M949)|Heat]] the best heist
// or to TMDB, for a title that is not in the library:
// 2. [Ran (1985)](https://www.themoviedb.org/movie/11645)
// Everything that is not such a line stays where it is.
export interface ListItem {
	// Lines of the note, with the indented ones below
	start: number;
	end: number;
	// Without the marker
	text: string;
	below: string[];
	link: string;
	name: string;
	comment: string;
}

const MARKER = /^(?:[-*+]|\d+[.)])\s+(.*)$/;
// Not pictures: ![[…]]
const WIKILINK = /(?:^|[^!])\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/;
const LINK = /(?:^|[^!])\[([^\]]*)\]\((?:<([^>]+)>|((?:[^()\s]|\([^()\s]*\))+))\)/;

function decode(link: string): string {
	try {
		return decodeURIComponent(link);
	} catch {
		return link;
	}
}

function findLink(text: string): Pick<ListItem, 'link' | 'name' | 'comment'> | null {
	const wiki = WIKILINK.exec(text);
	if (wiki?.[1]) return { link: wiki[1].trim(), name: (wiki[2] ?? wiki[1].split('/').pop() ?? '').trim(), comment: comment(text, wiki) };
	const link = LINK.exec(text);
	const path = link?.[2] ?? link?.[3];
	if (!link || !path || (/^[a-z][a-z\d+.-]*:/i.test(path) && !linkedTitle(path))) return null;
	return { link: decode(path.split('#')[0] ?? ''), name: link[1] ?? '', comment: comment(text, link) };
}

// What the user wrote after the link
const comment = (text: string, match: RegExpExecArray) => text.slice(match.index + match[0].length).replace(/^[\s:–—-]+/, '').trim();

export function parseItems(content: string): ListItem[] {
	const lines = content.split(/\r?\n/);
	const items: ListItem[] = [];
	const properties = lines[0]?.trimEnd() === '---' ? lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---') : -1;
	let fence = '';
	for (let start = properties + 1; start < lines.length; start++) {
		const line = lines[start] ?? '';
		const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (mark && (!fence || (mark.startsWith(fence) && line.trim() === mark))) {
			fence = fence ? '' : mark;
			continue;
		}
		const text = fence ? undefined : MARKER.exec(line)?.[1];
		const found = text === undefined ? null : findLink(text);
		if (text === undefined || !found) continue;
		let end = start + 1;
		while (/^\s+\S/.test(lines[end] ?? '')) end++;
		items.push({ start, end, text, below: lines.slice(start + 1, end), ...found });
	}
	return items;
}

export type NewItem = Pick<ListItem, 'text' | 'below'>;

// Puts these titles, in this order, in the places of the old ones
export function writeItems(content: string, items: NewItem[], isRanked: boolean): string {
	const eol = content.includes('\r\n') ? '\r\n' : '\n';
	const lines = content.split(/\r?\n/);
	const places = parseItems(content);
	const block = ({ text, below }: NewItem, i: number) => [`${isRanked ? `${i + 1}.` : '-'} ${text}`, ...below];
	const last = places.length - 1;
	if (last < 0) {
		if (items.length === 0) return content;
		while (lines.length > 0 && !lines[lines.length - 1]?.trim()) lines.pop();
		return [...lines, ...(lines.length > 0 ? [''] : []), ...items.flatMap(block), ''].join(eol);
	}
	// From the end, so the numbers of the lines stay right
	for (let i = last; i >= 0; i--) {
		const place = places[i];
		const here = i === last ? items.slice(last) : items.slice(i, i + 1);
		if (place) lines.splice(place.start, place.end - place.start, ...here.flatMap((item, j) => block(item, i + j)));
	}
	return lines.join(eol);
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
	const result = [...items];
	const [item] = result.splice(from, 1);
	if (item !== undefined) result.splice(Math.max(0, Math.min(to, result.length)), 0, item);
	return result;
}
