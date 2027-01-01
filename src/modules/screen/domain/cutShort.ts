// What a note said before it was written. next: what it becomes, when it is known ahead.
export interface Before { text: string; next?: string }

const HEAD = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;
const bodyOf = (text: string) => text.replace(HEAD, '').trim();

// Whether the writing of a note stopped before its end. A file is emptied then filled, and a power cut can leave zeros
// in place of what was not written yet.
export function isCutShort(now: string, { text, next }: Before): boolean {
	if (now === text || now === next) return false;
	const left = now.replace(/\0+$/, '');
	if (!left.trim()) return text.trim() !== '';
	if (left !== now) return true;
	if (next !== undefined) return next.startsWith(left);
	// Only the properties were being written: the rest of the note has to be whole
	if (left.startsWith('---') && !HEAD.test(left)) return true;
	const [body, found] = [bodyOf(text), bodyOf(left)];
	return found.length < body.length && body.startsWith(found);
}
