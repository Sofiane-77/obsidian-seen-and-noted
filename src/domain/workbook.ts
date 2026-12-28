import { isValidDate } from './dates';
import { isTitleColumn, isRatingColumn, isKnownColumn, splitYear } from './table';

// An .xlsx file is a zip of XML files. Only the values are read: no formula, no macro, no link to another file.
export const WORKBOOK_PARTS = /^xl\/(workbook\d*\.xml|sharedStrings\d*\.xml|styles\d*\.xml|_rels\/workbook\d*\.xml\.rels|worksheets\/[^/]+\.xml)$/i;

export interface Sheet {
	name: string;
	csv: string;
	// Lines under the header
	count: number;
	// Only a column of text, without a name: maybe titles, maybe not
	isGuess: boolean;
}
interface Cell { text: string; kind: 'text' | 'number' | 'date' }

// "x:row" in some files
const elements = (xml: string, name: string) => Array.from(xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])((?:[^>"]|"[^"]*")*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g')), ([, attributes = '', content = '']) => ({ attributes, content }));
const attribute = (attributes: string, name: string) => decode(new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`).exec(attributes)?.[1] ?? '');

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
function decode(text: string): string {
	return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex?: string, number?: string, name?: string) => {
		if (name) return ENTITIES[name] ?? whole;
		const code = hex ? parseInt(hex, 16) : Number(number);
		return code <= 0x10ffff ? String.fromCodePoint(code) : '';
	}).replace(/_x000D_/g, '').replace(/\r\n?/g, '\n');
}

// Bold words cut a text in pieces. The reading aid of Japanese texts is not part of them.
const textOf = (xml: string) => elements(xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't').map(({ content }) => decode(content)).join('');

type NumberKind = 'date' | 'percent' | null;
function kindOfFormat(id: number, code: string | undefined): NumberKind {
	if (code === undefined) return (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58) ? 'date' : id === 9 || id === 10 ? 'percent' : null;
	// Without the words between quotes, the colours and the escaped letters
	const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
	return /[yd]/i.test(bare) ? 'date' : bare.includes('%') ? 'percent' : null;
}

function readStyles(xml: string): NumberKind[] {
	const codes = new Map(elements(xml, 'numFmt').map(({ attributes }) => [Number(attribute(attributes, 'numFmtId')), attribute(attributes, 'formatCode')]));
	return elements(elements(xml, 'cellXfs')[0]?.content ?? '', 'xf').map(({ attributes }) => {
		const id = Number(attribute(attributes, 'numFmtId'));
		return kindOfFormat(id, codes.get(id));
	});
}

// Days since the end of 1899, or 1904 in old files of a Mac
function serialToDate(serial: number, is1904: boolean): string {
	const time = Math.floor(serial + (is1904 ? 1462 : 0) - 25569) * 86_400_000;
	if (serial < 1 || Math.abs(time) > 8.64e15) return '';
	const day = new Date(time).toISOString().slice(0, 10);
	return isValidDate(day) ? day : '';
}

// "AB12": 27
function columnOf(reference: string): number {
	const letters = /^[A-Z]{1,3}/.exec(reference)?.[0] ?? '';
	return Array.from(letters).reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}
const letterOf = (column: number): string => (column >= 26 ? letterOf(Math.floor(column / 26) - 1) : '') + String.fromCharCode(65 + column % 26);

function readRows(xml: string, strings: string[], styles: NumberKind[], is1904: boolean): Cell[][] {
	return elements(xml, 'row').map(({ content }) => {
		const row: Cell[] = [];
		let next = 0;
		for (const { attributes, content: inside } of elements(content, 'c')) {
			const place = columnOf(attribute(attributes, 'r'));
			const column = place >= 0 ? place : next;
			next = column + 1;
			const type = attribute(attributes, 't');
			const value = decode(elements(inside, 'v')[0]?.content ?? '');
			let cell: Cell = { text: '', kind: 'text' };
			if (type === 's') cell.text = strings[Number(value)] ?? '';
			else if (type === 'inlineStr') cell.text = textOf(inside);
			else if (type === 'str') cell.text = value;
			else if (type === 'b') cell.text = value === '1' ? 'true' : 'false';
			else if (type === 'd') cell = { text: value.slice(0, 10), kind: 'date' };
			else if (type !== 'e' && value !== '' && Number.isFinite(Number(value))) {
				const kind = styles[Number(attribute(attributes, 's') || 0)];
				// 8.3 can be kept as 8.3000000000000007
				const number = Number((Number(value) * (kind === 'percent' ? 100 : 1)).toPrecision(12));
				cell = kind === 'date' ? { text: serialToDate(Number(value), is1904), kind } : { text: String(number), kind: 'number' };
			}
			cell.text = cell.text.trim();
			if (cell.text) row[column] = cell;
		}
		return row;
	}).filter(row => row.length > 0);
}

// Excel takes "4/5" for the 4th of May, or the 5th of April: the rating is the smaller number
function ratingOf({ text, kind }: Cell): string {
	if (kind !== 'date') return text;
	const [low = 0, high = 0] = [Number(text.slice(5, 7)), Number(text.slice(8, 10))].sort((a, b) => a - b);
	return high === 5 || high === 10 ? `${low}/${high}` : '';
}

const filled = (row: Cell[]) => row.filter(cell => cell !== undefined);

// The header can come after a big title or some notes. null: the first line is already a film.
function findHeader(rows: Cell[][]): { index: number; hasNames: boolean } {
	let best = { index: -1, known: 0 };
	rows.slice(0, 20).forEach((row, index) => {
		const names = filled(row).filter(({ kind }) => kind === 'text').map(({ text }) => text);
		const known = names.some(isTitleColumn) ? names.filter(isKnownColumn).length : 0;
		if (known > best.known) best = { index, known };
	});
	if (best.index >= 0) return { index: best.index, hasNames: true };
	const index = Math.max(0, rows.findIndex(row => filled(row).length > 1));
	const first = filled(rows[index] ?? []);
	return { index, hasNames: first.length > 1 && first.every(({ text, kind }) => kind === 'text' && splitYear(text).year === null) };
}

const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;

function toSheet(name: string, rows: Cell[][]): Sheet | null {
	if (rows.length === 0) return null;
	const { index, hasNames } = findHeader(rows);
	const lines = rows.slice(hasNames ? index + 1 : index);
	const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
	const columns = Array.from({ length: width }, (_, column) => column).filter(column => rows.slice(index).some(row => row[column] !== undefined));
	const isGuess = !hasNames && columns.length === 1;
	const used = new Set<string>();
	const names = columns.map(column => {
		const text = (hasNames ? rows[index]?.[column]?.text ?? '' : isGuess ? 'Title' : '').replace(/\s+/g, ' ') || letterOf(column);
		let name = text;
		for (let i = 2; used.has(name); i++) name = `${text} (${i})`;
		used.add(name);
		return name;
	});
	const csv = [names, ...lines.map(row => columns.map((column, i) => {
		const cell = row[column];
		return !cell ? '' : isRatingColumn(names[i] ?? '') ? ratingOf(cell) : cell.text;
	}))].map(line => line.map(quote).join(',')).join('\n');
	return lines.length > 0 ? { name, csv, count: lines.length, isGuess } : null;
}

// The sheets with something in them. Those the author has hidden are left out.
export function readWorkbook(parts: { name: string; text: string }[]): Sheet[] {
	const find = (pattern: RegExp) => parts.find(({ name }) => pattern.test(name))?.text ?? '';
	const book = find(/^xl\/workbook\d*\.xml$/i);
	if (!book) throw new Error('Not a workbook');
	const strings = elements(find(/sharedStrings\d*\.xml$/i), 'si').map(({ content }) => textOf(content));
	const styles = readStyles(find(/styles\d*\.xml$/i));
	const is1904 = /^(1|true)$/.test(attribute(elements(book, 'workbookPr')[0]?.attributes ?? '', 'date1904'));
	const paths = new Map(elements(find(/\.rels$/i), 'Relationship').map(({ attributes }) => [attribute(attributes, 'Id'), attribute(attributes, 'Target').replace(/^\/?(xl\/)?/, 'xl/').toLowerCase()]));
	return elements(book, 'sheet').flatMap(({ attributes }) => {
		if (/hidden/i.test(attribute(attributes, 'state'))) return [];
		const path = paths.get(attribute(attributes, 'id'));
		const xml = parts.find(({ name }) => name.toLowerCase() === path)?.text;
		return xml === undefined ? [] : toSheet(attribute(attributes, 'name'), readRows(xml, strings, styles, is1904)) ?? [];
	});
}
