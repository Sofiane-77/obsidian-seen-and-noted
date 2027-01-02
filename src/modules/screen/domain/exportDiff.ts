import { parseCsv } from './csv';
import { writeCsv } from './export';
import { toDay } from './importedTitle';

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

// A column 1.1.1 did not write: it does not make a line new
const ADDED = 'imdb_id';

// 1.1.1 wrote a day, or noon in universal time. Written as it did, a line sent then is known, in another time zone or in summer time too.
function asSent(value: string): string {
	if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value)) return toDay(value) ?? value;
	return /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\+00:00$/.test(value) ? `${toDay(value.replace(' ', 'T'))} 12:00:00+00:00` : value;
}

// The line 1.1.1 wrote for an episode: without its day
function undatedKey(row: Record<string, string>): string | null {
	if (row['media_type'] !== 'episode') return null;
	return hash(JSON.stringify(Object.entries(row).filter(([column]) => column !== ADDED).map(([column, value]) => [column, column === 'watched_at' ? 'unknown' : column === 'end_date' ? '' : value])));
}

// The rating of a film follows its last viewing: the line of the one before loses it, which is not news
function keysOf(row: Record<string, string>): { full: string; unrated: string; isRated: boolean } {
	const cells = Object.entries(row).filter(([column]) => column !== ADDED).map(([column, value]) => [column, asSent(value)] as const);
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
	// Sent without its day: its first viewing is there already, the later ones are not
	const met = new Set<string>();
	const fresh = rows.filter(row => {
		const undated = undatedKey(row);
		const isFirst = undated !== null && !met.has(undated);
		if (undated !== null) met.add(undated);
		if (isFirst && known.has(undated)) return false;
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

// Each file has the names of the columns. A line that is too long by itself stays whole.
export function splitBytes(text: string, most: number): string[] {
	const encoder = new TextEncoder();
	const sizeOf = (part: string) => encoder.encode(part).length;
	if (sizeOf(text) <= most) return [text];
	const rows = parseCsv(text).map(row => ({ row, size: sizeOf(writeCsv(Object.values(row), [])) }));
	const columns = Object.keys(rows[0]?.row ?? {});
	const head = sizeOf(writeCsv(columns, []));
	const files: string[][][] = [];
	let total = Infinity;
	for (const { row, size } of rows) {
		if (total + size > most) {
			files.push([]);
			total = head;
		}
		files[files.length - 1]?.push(Object.values(row));
		total += size;
	}
	return files.map(lines => writeCsv(columns, lines));
}
