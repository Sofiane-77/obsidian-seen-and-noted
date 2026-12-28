// Some sites write semicolons or tabs. The first line tells.
function separatorOf(source: string): string {
	const header = (/^[^\r\n]*/.exec(source)?.[0] ?? '').replace(/"[^"]*"/g, '');
	const count = (char: string) => header.split(char).length;
	return [';', '\t'].reduce((best, char) => count(char) > count(best) ? char : best, ',');
}

// RFC 4180: quoted fields can contain commas, quotes and line breaks. One object per line.
export function parseCsv(text: string): Record<string, string>[] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let isQuoted = false;
	const source = text.replace(/^\uFEFF/, '');
	const separator = separatorOf(source);
	const endRow = () => {
		row.push(field);
		if (row.some(Boolean)) rows.push(row);
		row = [];
		field = '';
	};
	for (let i = 0; i < source.length; i++) {
		const char = source[i] as string;
		if (isQuoted) {
			if (char !== '"') field += char;
			else if (source[i + 1] === '"') { field += '"'; i++; }
			else isQuoted = false;
		} else if (char === '"' && field === '') isQuoted = true;
		else if (char === separator) { row.push(field); field = ''; }
		else if (char === '\n') endRow();
		else if (char !== '\r') field += char;
	}
	endRow();
	const [header, ...lines] = rows;
	return header ? lines.map(line => Object.fromEntries(header.map((name, i) => [name.trim(), line[i] ?? '']))) : [];
}
