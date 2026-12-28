import { parseCsv } from './csv';
import { writeCsv } from './export';

// What was already sent to each site. Sites add what they are given: only the new lines have to go.
export type SentLines = Record<string, { date: string; keys: string[] }>;

export function hash(text: string): string {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		a = Math.imul(a ^ code, 2654435761);
		b = Math.imul(b ^ code, 1597334677);
	}
	return ((a ^ (b >>> 15)) >>> 0).toString(36) + ((b ^ (a >>> 13)) >>> 0).toString(36);
}

const isRating = (column: string) => /^(rating|score)$/i.test(column);

// The rating of a film follows its last viewing: the line of the one before loses it, which is not news
function keysOf(row: Record<string, string>): { full: string; unrated: string; isRated: boolean } {
	const cells = Object.entries(row);
	return {
		full: hash(JSON.stringify(cells)),
		unrated: hash(JSON.stringify(cells.filter(([column]) => !isRating(column)))),
		isRated: cells.some(([column, value]) => isRating(column) && value !== ''),
	};
}

export function lineKeys(text: string): string[] {
	return Array.from(new Set(parseCsv(text).map(keysOf).flatMap(({ full, unrated }) => [full, unrated])));
}

// Null when there is nothing new
export function onlyNew(text: string, sent: string[]): string | null {
	const known = new Set(sent);
	const rows = parseCsv(text);
	const fresh = rows.filter(row => {
		const { full, unrated, isRated } = keysOf(row);
		return !known.has(full) && (isRated || !known.has(unrated));
	});
	const [first] = fresh;
	return first ? writeCsv(Object.keys(first), fresh.map(row => Object.values(row))) : null;
}

export function splitLines(text: string, most: number): string[] {
	const rows = parseCsv(text);
	const [first] = rows;
	if (!first || rows.length <= most) return first ? [text] : [];
	return Array.from({ length: Math.ceil(rows.length / most) }, (_, i) => writeCsv(Object.keys(first), rows.slice(i * most, (i + 1) * most).map(row => Object.values(row))));
}
