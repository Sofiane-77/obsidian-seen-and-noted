export const QUOTE_STYLES = ['block', 'callout', 'inline'] as const;
export type QuoteStyle = typeof QUOTE_STYLES[number];

// source: a link to the note of the title, with its year. The marks “ ” come from the language.
export function formatQuote(text: string, source: string, style: QuoteStyle, marks: readonly [string, string]): string {
	const lines = text.split(/\r?\n/).map(line => line.trim());
	if (style === 'inline') return `${marks[0]}${lines.filter(Boolean).join(' ')}${marks[1]} (${source})`;
	const quoted = [...lines, '', `— ${source}`].map(line => `> ${line}`.trimEnd());
	return (style === 'callout' ? ['> [!quote]', ...quoted] : quoted).join('\n');
}

// A quote on its own lines, whatever is around the cursor. Inline, it goes where the cursor is.
export function placeQuote(quote: string, style: QuoteStyle, before: string, after: string): string {
	if (style === 'inline') return `${before && !/[\s(«“"]$/.test(before) ? ' ' : ''}${quote}`;
	return `${before.trim() ? '\n\n' : ''}${quote}\n${after.trim() ? '\n' : ''}`;
}
