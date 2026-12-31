// The words that the other text does not have, to show where two versions differ
export interface Piece { text: string; isOwn: boolean }

const MOST = 1200;

// a and b are cut in words. True: the word of a is also in b, in the same order.
function sharedWords(a: string[], b: string[]): boolean[] {
	const shared = a.map(() => false);
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) shared[start++] = true;
	let end = 0;
	while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) shared[a.length - 1 - end++] = true;
	const [left, right] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
	if (left.length > MOST || right.length > MOST) {
		// Too long to compare in order
		const known = new Set(right);
		left.forEach((word, i) => shared[start + i] = known.has(word));
		return shared;
	}
	const lengths = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
	const at = (i: number, j: number) => lengths[i]?.[j] ?? 0;
	for (let i = left.length - 1; i >= 0; i--) {
		const row = lengths[i];
		for (let j = right.length - 1; row && j >= 0; j--) row[j] = left[i] === right[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
	}
	for (let i = 0, j = 0; i < left.length && j < right.length;) {
		if (left[i] === right[j]) { shared[start + i] = true; i++; j++; }
		else if (at(i + 1, j) >= at(i, j + 1)) i++;
		else j++;
	}
	return shared;
}

const MARKS = '.,;:!?…';
// Words, spaces and punctuation: "Rex," and "Rex" have the same word
const cut = (text: string) => text.match(new RegExp(`\\s+|[${MARKS}]+|[^\\s${MARKS}]+`, 'g')) ?? [];
const isSpace = (token: string) => /^\s/.test(token);
const isMark = (token: string) => MARKS.includes(token.charAt(0));

// Nothing is marked when they have nothing in common: everything would be
export function piecesOf(text: string, other: string): Piece[] {
	const tokens = cut(text);
	const own = tokens.filter(token => !isSpace(token));
	const shared = sharedWords(own, cut(other).filter(token => !isSpace(token)));
	if (!own.some((word, i) => shared[i] && !isMark(word))) return [{ text, isOwn: false }];
	// A comma alone between two words that differ says nothing
	own.forEach((word, i) => { if (isMark(word) && i > 0 && !shared[i - 1] && !shared[i + 1]) shared[i] = false; });
	const pieces: Piece[] = [];
	let next = 0;
	for (const token of tokens) {
		// A space between two words of the same kind goes with them
		const isOwn = isSpace(token) ? next > 0 && next < own.length && !shared[next - 1] && !shared[next] : !shared[next++];
		const last = pieces[pieces.length - 1];
		if (last?.isOwn === isOwn) last.text += token;
		else pieces.push({ text: token, isOwn });
	}
	return pieces;
}
