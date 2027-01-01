import type { TextFile } from './importedTitle';
import { ownText } from './kept';
import type { Row } from './table';

// Notion ends the name of its files with an id: "Films 0123….csv", next to a folder with a page for each line
const ID = /[ _-][0-9a-f]{32}(_all)?(?=\.\w+$|$)/i;
export const isNotionTable = (name: string) => /[ _-][0-9a-f]{32}(_all)?\.csv$/i.test(name);
// Notion gives a table twice: whole, and with only the columns and the lines its page shows
export const isPartOfNotion = (name: string, files: TextFile[]) => /[ _-][0-9a-f]{32}\.csv$/i.test(name) && files.some(file => file.name.toLowerCase() === name.toLowerCase().replace(/\.csv$/, '_all.csv'));
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();


interface Page { title: string; text: string }

export function notionPages(files: TextFile[], table: string): Page[] {
	const folder = `${table.replace(/\.csv$/i, '').replace(ID, '')}/`;
	return files.flatMap(({ name, text }): Page[] => {
		const path = name.split('/');
		const file = path.pop() ?? '';
		// The pages inside these pages are something else
		if (!/\.md$/i.test(file) || `${path.map(part => part.replace(ID, '')).join('/')}/` !== folder.split('/').map(part => part.replace(ID, '')).join('/')) return [];
		const [, title = '', body = ''] = /^\uFEFF?# (.*)(?:\r?\n([\s\S]*))?$/.exec(text) ?? [];
		return title ? [{ title: flat(title), text: body.replace(/\r\n/g, '\n').trim() }] : [];
	});
}

// The page repeats the line of the table before its own text: "Year: 1995"
function splitProperties(page: Page, row: Row): { score: number; properties: string; text: string } {
	const lines = page.text.split('\n');
	const values = Object.values(row).map(flat).join('\n');
	const isProperty = (line: string) => Object.keys(row).some(name => name && line.startsWith(`${name}: `));
	let count = 0;
	let score = 0;
	// A value can be on several lines
	while (count < lines.length && (isProperty(lines[count] ?? '') || (count > 0 && flat(lines[count] ?? '') !== '' && values.includes(flat(lines[count] ?? ''))))) {
		const line = lines[count++] ?? '';
		if (Object.entries(row).some(([name, value]) => value.trim() && flat(line) === flat(`${name}: ${value}`))) score++;
	}
	return { score, properties: lines.slice(0, count).map(flat).join('\n'), text: lines.slice(count).join('\n') };
}

// Links to other pages of Notion lead nowhere here: their name stays
const withoutLinks = (text: string) => text.replace(/(!?)\[([^\]]*)\]\(([^()\s]*\.(?:md|csv)(?:#[^()\s]*)?)\)/gi, (all, image: string, name: string, url: string) => image || /^https?:/i.test(url) ? all : name).replace(/^<\/?(?:aside|details|summary)>\s*$/gim, '');

// What was written inside the page of this line. Two films with the same name: the one with the same year, rating…
// Nothing tells two pages apart: they are about the same film, so none is lost.
export function notionText(pages: Page[], title: string, row: Row, known: string[]): string {
	const same = pages.filter(page => page.title === flat(title)).map(page => splitProperties(page, row)).sort((a, b) => b.score - a.score);
	const best = same.filter(({ score }) => score === same[0]?.score);
	if (best.some(({ properties }) => properties !== best[0]?.properties)) return '';
	return Array.from(new Set(best.map(({ text }) => ownText(withoutLinks(text), title, known)))).filter(Boolean).join('\n\n');
}
