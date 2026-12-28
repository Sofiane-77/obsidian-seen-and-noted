export interface LinkPlace { line: number }
export interface HeadingPlace { line: number; level: number }
export interface SectionPlace { start: number; end: number }

export interface Mention { line: number; text: string }

// Text without its marks: links keep their label
export function plainText(markdown: string): string {
	return markdown
		.replace(/%%[\s\S]*?%%/g, ' ')
		.replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, (_, label: string) => label.split('#')[0]?.split('/').pop() ?? '')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\s\^[\w-]+$/gm, '')
		.replace(/^\s*(?:>\s?)*(?:\[![^\]]*\][+-]?\s*)?(?:#{1,6}\s+|[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+)?/gm, '')
		.replace(/(\*\*|__|==|~~|`)/g, '')
		.replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, '$1$2')
		.replace(/\s+/g, ' ').trim();
}

// A line like “Heat ★★★★” of a daily note says nothing more than the title
export function saysSomething(markdown: string): boolean {
	const text = plainText(markdown.replace(/!?\[\[[^\]]*\]\]|!?\[[^\]]*\]\([^)]*\)/g, ' '));
	return (text.match(/\p{L}{2,}/gu) ?? []).length >= 3;
}

// What was written around each link: the paragraph, or everything under the heading that holds the link
export function mentionsIn(content: string, links: LinkPlace[], headings: HeadingPlace[], sections: SectionPlace[]): Mention[] {
	const lines = content.split(/\r?\n/);
	const found = new Map<number, Mention>();
	for (const { line } of links) {
		const heading = headings.find(place => place.line === line);
		const next = heading && headings.find(place => place.line > line && place.level <= heading.level);
		const section = sections.find(({ start, end }) => start <= line && line <= end);
		// One item of a list, with what is indented under it
		const isItem = /^\s*(?:[-*+]|\d+[.)])\s/.test(lines[line] ?? '');
		const indent = /^\s*/.exec(lines[line] ?? '')?.[0].length ?? 0;
		let itemEnd = line + 1;
		while (itemEnd < lines.length && (lines[itemEnd] ?? '').trim() && (/^\s*/.exec(lines[itemEnd] ?? '')?.[0].length ?? 0) > indent) itemEnd++;
		const [start, end] = heading ? [line + 1, next?.line ?? lines.length] : isItem ? [line, itemEnd] : [section?.start ?? line, (section?.end ?? line) + 1];
		const markdown = lines.slice(start, end).join('\n');
		if (found.has(start) || !saysSomething(markdown)) continue;
		found.set(start, { line, text: plainText(markdown) });
	}
	return Array.from(found.values());
}
