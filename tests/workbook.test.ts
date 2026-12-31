import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readImport } from '../src/modules/screen/domain/imports';
import { readWorkbook, WORKBOOK_PARTS } from '../src/modules/screen/domain/workbook';
import { parseCsv } from '../src/modules/screen/domain/csv';
import { readZip } from '../src/modules/screen/services/zip';

async function open(name: string) {
	const { buffer, byteOffset, byteLength } = readFileSync(`tests/fixtures/${name}`);
	return readWorkbook(await readZip(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, WORKBOOK_PARTS));
}

// The least a workbook can have
function book(rows: string, { styles = '', date1904 = '', strings = '' } = {}) {
	const [sheet] = readWorkbook([
		{ name: 'xl/workbook.xml', text: `<workbook><workbookPr${date1904}/><sheets><sheet name="A" sheetId="1" r:id="r1"/></sheets></workbook>` },
		{ name: 'xl/_rels/workbook.xml.rels', text: '<Relationships><Relationship Target="/xl/worksheets/sheet1.xml" Id="r1"/></Relationships>' },
		{ name: 'xl/worksheets/sheet1.xml', text: `<worksheet><sheetData>${rows}</sheetData></worksheet>` },
		{ name: 'xl/styles.xml', text: styles }, { name: 'xl/sharedStrings.xml', text: strings },
	]);
	return sheet ? parseCsv(sheet.csv) : null;
}
const text = (value: string) => `<c t="inlineStr"><is><t>${value}</t></is></c>`;
const row = (...cells: string[]) => `<row>${cells.join('')}</row>`;

describe('Excel files', () => {
	it('reads the sheets that are shown, with their dates and texts', async () => {
		const sheets = await open('films.xlsx');
		expect(sheets.map(({ name, count, isGuess }) => [name, count, isGuess])).toEqual([['Mes films', 3, false], ['À voir', 1, false], ['Stats', 2, false], ['Livres', 1, false]]);
		expect(parseCsv(sheets[0]?.csv ?? '')).toMatchObject([
			{ Titre: 'Heat', Année: '1995', 'Note /10': '8.5', 'Vu le': '2024-03-05', Avis: 'Un « grand » film,\navec Al & Bob', Vu: 'true' },
			{ Titre: 'Nouveau Volet', 'Vu le': '2024-12-31' }, { Titre: 'Ran (1985)', 'Note /10': '7', Vu: 'false' },
		]);
	});
	it('goes through the same import as a .csv', async () => {
		const [films, wished] = await open('films.xlsx');
		const { titles } = readImport([{ name: 'Mes films.csv', text: films?.csv ?? '' }, { name: 'À voir.csv', text: wished?.csv ?? '' }]);
		expect(titles.map(({ title, year, rating, isWatched, viewings }) => [title, year, rating, isWatched, viewings[0]?.date])).toEqual([
			['Heat', 1995, 4.25, true, '2024-03-05'], ['Nouveau Volet', 2025, 5, true, '2024-12-31'], ['Ran', 1985, 3.5, true, undefined], ['Paris, Texas', null, null, false, undefined],
		]);
	});
	it('keeps the first line when it is already a film', async () => {
		const [sheet] = await open('sans-entete.xlsx');
		expect(parseCsv(sheet?.csv ?? '')).toEqual([{ A: '1', B: 'Heat (1995)', C: 'watched' }, { A: '2', B: 'Paris, Texas (1984)', C: '' }]);
		expect(readImport([{ name: 'x.csv', text: sheet?.csv ?? '' }], { columns: { B: 'title', C: 'status' } }).titles.map(({ title }) => title)).toEqual(['Heat', 'Paris, Texas']);
	});
	it('gives back the ratings that Excel took for dates', () => {
		const styles = '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="16"/></cellXfs></styleSheet>';
		// 4 May 2026 in French, 5 April in English
		expect(book(row(text('Titre'), text('Note'), text('Vu le')) + [46146, 46117].map(day => row(text('Heat'), `<c s="1"><v>${day}</v></c>`, `<c s="1"><v>${day}</v></c>`)).join(''), { styles }))
			.toEqual([{ Titre: 'Heat', Note: '4/5', 'Vu le': '2026-05-04' }, { Titre: 'Heat', Note: '4/5', 'Vu le': '2026-04-05' }]);
	});
	it('knows dates from numbers', () => {
		const styles = '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[$-40C]d mmmm yyyy"/><numFmt numFmtId="165" formatCode="0.0&quot; day&quot;"/></numFmts><cellXfs><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="9"/></cellXfs></styleSheet>';
		const rows = row(text('Title'), text('a'), text('b'), text('c')) + row(text('Heat'), '<c s="0"><v>45356.9</v></c>', '<c s="1"><v>8.3000000000000007</v></c>', '<c s="2"><v>0.85</v></c>');
		expect(book(rows, { styles })).toEqual([{ Title: 'Heat', a: '2024-03-05', b: '8.3', c: '85' }]);
		expect(book(row(text('Title'), text('a')) + row(text('Heat'), '<c s="0"><v>43894</v></c>'), { styles, date1904: ' date1904="1"' })).toEqual([{ Title: 'Heat', a: '2024-03-05' }]);
	});
	it('survives odd files', () => {
		expect(book('')).toBeNull();
		expect(book(row(text('Title'), text('Title'), '<c t="e"><v>#DIV/0!</v></c>') + row(text('Heat &amp; &#233;'), text('b'), '<c><v>1</v></c>', '<c t="s"><v>99</v></c>'))).toEqual([{ Title: 'Heat & é', 'Title (2)': 'b', C: '1' }]);
		expect(book(row('<c t="s"><v>0</v></c>', text('x')) + row(text('東京'), text('y')), { strings: '<sst><si><t>Ti</t><t>tle</t><rPh sb="0" eb="1"><t>no</t></rPh></si></sst>' })).toEqual([{ Title: '東京', x: 'y' }]);
		expect(() => readWorkbook([])).toThrow();
	});
	it('takes a lone column for titles, as a guess', () => {
		expect(book(row(text('Heat')) + row(text('Ran')))).toEqual([{ Title: 'Heat' }, { Title: 'Ran' }]);
	});
	it('reads a long sheet quickly', () => {
		const start = Date.now();
		expect(book(row(text('Title'), text('Year')) + row(text('Heat'), '<c><v>1995</v></c>').repeat(20_000))).toHaveLength(20_000);
		expect(Date.now() - start).toBeLessThan(5000);
	});
});
