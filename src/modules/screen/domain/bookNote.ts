import { normalize } from './search';

export interface NoteName { path: string; name: string; aliases: string[] }

const simplify = (text: string) => normalize(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// The note of a book: "Shining", or "Shining - Stephen King". Null rather than a guess.
export function findBookNote(title: string, authors: string[], notes: Iterable<NoteName>): string | null {
	const wanted = simplify(title);
	if (!wanted) return null;
	const surnames = authors.map(author => simplify(author).split(' ').pop() ?? '').filter(Boolean);
	let withAuthor: string | null = null;
	for (const { path, name, aliases } of notes) {
		const names = [name, ...aliases].map(simplify);
		if (names.includes(wanted)) return path;
		const isBoth = names.some(text => ` ${text} `.includes(` ${wanted} `) && surnames.some(surname => ` ${text} `.includes(` ${surname} `)));
		if (isBoth) withAuthor ??= path;
	}
	return withAuthor;
}
