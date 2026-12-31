import { fillText, type Variables } from './template';

// "- {{link}} {{rating}}" without a rating must not end with a space
export function dailyLine(pattern: string, variables: Variables): string {
	return fillText(pattern, variables).replace(/\s*\n\s*/g, ' ').trimEnd();
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

interface Heading { index: number; level: number; text: string }

// "#" is also a comment in properties and in code
function headings(lines: string[]): Heading[] {
	const found: Heading[] = [];
	const end = lines[0]?.trimEnd() === '---' ? lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---') : -1;
	let fence = '';
	for (let index = end + 1; index < lines.length; index++) {
		const line = lines[index] ?? '';
		const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (mark?.startsWith(fence) && line.trim() === mark) fence = '';
			continue;
		}
		if (mark) {
			fence = mark;
			continue;
		}
		const match = HEADING.exec(line);
		if (match) found.push({ index, level: match[1]?.length ?? 1, text: (match[2] ?? '').toLowerCase() });
	}
	return found;
}

// Adds a line at the end of the section, or of the note without a heading
export function insertLine(content: string, line: string, heading: string): string {
	const eol = content.includes('\r\n') ? '\r\n' : '\n';
	const append = (text: string) => `${content}${content === '' || content.endsWith('\n') ? '' : eol}${text}${eol}`;
	const title = heading.trim().replace(/^#+\s*/, '');
	if (!title) return append(line);

	const lines = content.split(/\r?\n/);
	const all = headings(lines);
	const section = all.find(({ text }) => text === title.toLowerCase());
	if (!section) return append(`${content.trim() ? eol : ''}${/^#{1,6}\s/.test(heading.trim()) ? heading.trim() : `## ${title}`}${eol}${eol}${line}`);
	let end = all.find(({ index, level }) => index > section.index && level <= section.level)?.index ?? lines.length;
	while (end - 1 > section.index && !lines[end - 1]?.trim()) end--;
	lines.splice(end, 0, ...(end - 1 === section.index ? ['', line] : [line]));
	// The next heading keeps a blank line above it
	if (end - 1 === section.index && lines[end + 2]?.startsWith('#')) lines.splice(end + 2, 0, '');
	const result = lines.join(eol);
	return result.endsWith('\n') ? result : result + eol;
}

// What a single insertion added. Empty: something else changed too.
export function insertedText(before: string, after: string): string {
	let start = 0;
	while (start < before.length && before[start] === after[start]) start++;
	const added = after.slice(start, after.length - (before.length - start));
	return after.length > before.length && before.slice(0, start) + added + before.slice(start) === after ? added : '';
}
