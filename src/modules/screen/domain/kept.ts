import { isObject, type Json } from './json';
import { EXTRAS, toDay, type Extra, type ImportedTitle } from './importedTitle';
import { toList, toText } from './frontmatter';
import { bodyOf } from './merge';
import { normalize } from './search';

// What an import found and has no place here: kept whole at the end of the note, in a folded block of Obsidian.
export interface Kept { from: string; fields: [string, string][]; text: string }

const flat = (text: string) => text.replace(/^>+ ?/gm, '').replace(/\s+/g, ' ').trim();
const paragraphs = (text: string) => text.replace(/\r\n/g, '\n').split(/\n[ \t]*\n/).map(part => part.replace(/^\n+|\s+$/g, '')).filter(Boolean);

// ---- What the other plugin knows ----

// "manualDirector", "tmdb_url" -> words
const wordsOf = (name: string) => normalize(name.replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// TMDB already says it, or only the other plugin has a use for it
const PUBLIC = new Set(['poster', 'posters', 'image', 'images', 'cover', 'backdrop', 'banner', 'thumbnail', 'logo', 'fanart', 'affiche', 'affisch', 'trailer', 'trailers', 'imdb', 'tmdb', 'tvdb', 'omdb', 'trakt', 'metascore', 'metacritic', 'rotten', 'online', 'community', 'votes', 'popularity',
	'genre', 'genres', 'cast', 'crew', 'actor', 'actors', 'acteurs', 'skadespelare', 'director', 'directors', 'directed', 'realisateur', 'realisateurs', 'regissor', 'writer', 'writers', 'producer', 'producers', 'studio', 'studios', 'network', 'networks', 'companies',
	'plot', 'overview', 'synopsis', 'handling', 'tagline', 'runtime', 'langd', 'language', 'languages', 'country', 'countries', 'awards', 'budget', 'revenue', 'certification', 'rated', 'released', 'release', 'premiere', 'airing', 'aired', 'air',
	'synced', 'sync', 'fetched', 'updated', 'modified', 'schema', 'cssclass', 'cssclasses']);
const LAST = new Set(['id', 'ids', 'uuid', 'slug', 'path', 'url', 'uri', 'hash', 'version']);
const WHOLE = new Set(['type', 'subtype', 'kind', 'title', 'titel', 'titre', 'name', 'year', 'annee', 'description', 'duration', 'duree', 'link', 'data source', 'source', 'seasons', 'season', 'episodes', 'total episodes', 'episode duration', 'episode count', 'original title', 'english title', 'original name', 'tv status', 'box office', 'ratings', 'streaming services', 'streaming availability', 'aliases', 'position', 'publish', 'progress', 'first air year', 'last watched date', 'last activity at', 'date']);
const OWN = new Set(['my', 'own', 'personal', 'manual', 'custom']);
const SITES = /^(https?:\/\/\S*(themoviedb|tmdb|imdb|thetvdb|omdbapi|stremio|media-amazon|trakt\.tv|letterboxd|boxd\.it)\S*|(stremio|nuvio):\/\/\S+)$/i;

export function isPublic(name: string): boolean {
	const words = wordsOf(name);
	return !words.some(word => OWN.has(word)) && (words.length === 0 || WHOLE.has(words.join(' ')) || words.some(word => PUBLIC.has(word)) || LAST.has(words[words.length - 1] ?? ''));
}

// "comfortScore", "date_added" -> "Comfort score", "Date added". A name with spaces was chosen by someone.
function readable(name: string): string {
	const text = /[\s:]/.test(name.trim()) ? name.trim() : name.replace(/([\p{Ll}\d])(\p{Lu})(?=\p{Ll})/gu, (_, end: string, start: string) => `${end} ${start.toLowerCase()}`).replace(/[_-]+/g, ' ').trim();
	return text.charAt(0).toUpperCase() + text.slice(1);
}

function valueText(value: unknown): string {
	if (value === true) return '✓';
	if (Array.isArray(value)) return value.map(valueText).filter(Boolean).join(', ');
	if (isObject(value)) return Object.entries(value).map(([name, inner]) => {
		const text = inner === false ? '' : valueText(inner);
		return text === '✓' ? readable(name) : text && `${readable(name)}: ${text}`;
	}).filter(Boolean).join(', ');
	const text = toText(value).trim();
	// A day says enough
	return /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-][\d:]+)?$/.test(text) ? toDay(text) ?? text : text;
}

const LABELS: Record<string, Extra['name']> = { priority: 'priority', mood: 'mood', tags: 'tags', tag: 'tags' };

// Every field nobody used. false and 0 are what a field says when it was never filled.
export function leftovers(record: Json, used: ReadonlySet<string>): Extra[] {
	return Object.entries(record).flatMap(([name, value]): Extra[] => {
		if (used.has(name) || isPublic(name) || value === false || value === 0) return [];
		const known = LABELS[wordsOf(name).join(' ')];
		// Media DB writes its own tag
		const text = known === 'tags' ? toList(value).filter(tag => !/^#?mediaDB\//i.test(tag)).join(', ') : valueText(value);
		return !text || text === 'none' || SITES.test(text) ? [] : [{ name: known ?? readable(name), value: text }];
	});
}

// Reads a record and says which of its fields were used
export function watchFields<T extends Json>(record: T): { record: T; used: Set<string> } {
	const used = new Set<string>();
	return { used, record: new Proxy(record, { get: (target, name) => { if (typeof name === 'string') used.add(name); return Reflect.get(target, name) as unknown; } }) };
}

// ---- The text of its note ----

const PLACEHOLDERS = [/^\(Your thoughts go here\)$/, /^_Добавьте сюда[^\n]*_$/, /^（请在此处填写你的观后感）$/, /^_No watches logged yet\._$/];
const HEADING = /^(#{1,6})\s+(.*)$/;

// Without what is already imported, what the plugin writes by itself and what would run again here
export function ownText(content: string, title: string, known: string[]): string {
	const said = new Set(known.flatMap(text => [text, ...paragraphs(text)]).map(flat));
	const lines = bodyOf(content).replace(/\r\n/g, '\n')
		.replace(/<!-- (cinevault:[\w-]+|mediavault):start -->[\s\S]*?<!-- \1:end -->/g, '')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/^([ \t>]*)(`{3,}|~{3,})[ \t]*[\w-]+[^\n]*\n[\s\S]*?^[ \t>]*\2[ \t]*$/gm, '')
		.split('\n').filter(line => !/^\s*(!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\))\s*$/.test(line) && !/`(=|\$=) ?/.test(line));
	// A heading ends the paragraph before it
	const parts = paragraphs(lines.map(line => HEADING.test(line) ? `\n${line}\n` : line).join('\n')).filter(part => {
		const heading = HEADING.exec(part)?.[2];
		return heading !== undefined ? flat(heading) !== flat(title) : !/^([-*_] ?){3,}$/.test(part) && !said.has(flat(part)) && !PLACEHOLDERS.some(pattern => pattern.test(part.trim()));
	});
	const kept: string[] = [];
	// From the end: a heading with nothing under it says nothing
	for (const part of parts.reverse()) {
		const level = HEADING.exec(part)?.[1]?.length;
		const next = HEADING.exec(kept[0] ?? '')?.[1]?.length;
		if (level !== undefined && (kept.length === 0 || (next !== undefined && next <= level))) continue;
		kept.unshift(part);
	}
	return kept.join('\n\n');
}

export function commentsOf({ comment, viewings, episodeNotes }: ImportedTitle): string[] {
	return [comment, ...viewings.map(viewing => viewing.comment), ...episodeNotes.map(note => note.comment)].filter(Boolean);
}

// ---- The block in our note ----

const cleanName = (name: string) => name.replace(/[|[\]\r\n]+/g, ' ').trim();
const quote = (text: string) => text.split('\n').map(line => line ? `> ${line}` : '>').join('\n');
const BLOCK = /^> ?\[!imported\|([^\]]*)\][-+]?.*(?:\r?\n>.*)*/gm;

// What was brought in, as short marks after the name of the source: Obsidian does not show them.
// They tell what the user changed or removed since. A mark is 4 characters, a field has two: its name and its value.
interface Marks { fields: Map<string, string>; parts: Set<string> }

function markOf(text: string): string {
	let hash = 0x811c9dc5;
	for (const char of flat(text)) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193);
	return ((hash >>> 0) % 36 ** 4).toString(36).padStart(4, '0');
}

const marksOf = ({ fields, text }: Pick<Kept, 'fields' | 'text'>): Marks => ({ fields: new Map(fields.map(([name, value]) => [markOf(name), markOf(value)])), parts: new Set(paragraphs(text).map(markOf)) });
const writeMarks = ({ fields, parts }: Marks) => `${Array.from(fields, pair => pair.join('')).join('')}.${Array.from(parts).join('')}`;

function readMarks(text: string): Marks {
	const [fields = '', parts = ''] = text.split('.');
	return { fields: new Map(Array.from(fields.matchAll(/(\w{4})(\w{4})/g), ([, name = '', value = '']) => [name, value])), parts: new Set(parts.match(/\w{4}/g) ?? []) };
}

// heading: the first line, in the language of the user
export function writeBlock(kept: Kept, heading: string, marks = marksOf(kept)): string {
	const { from, fields, text } = kept;
	return quote([`[!imported|${cleanName(from)}|${writeMarks(marks)}]- ${heading}`, ...fields.map(([name, value]) => `- ${name}: ${value}`), ...(text ? [...(fields.length > 0 ? [''] : []), text] : [])].join('\n'));
}

function parseBlock(block: string, info: string): Kept & { heading: string } {
	const [head = '', ...lines] = block.split(/\r?\n/).map(line => line.replace(/^> ?/, ''));
	const fields: [string, string][] = [];
	let i = 0;
	for (; i < lines.length; i++) {
		const [, name, value] = /^- ([^:]+): (.*)$/.exec(lines[i] ?? '') ?? [];
		if (name === undefined || value === undefined) break;
		fields.push([name.trim(), value]);
	}
	return { from: sourceOf(info), fields, text: lines.slice(i).join('\n').trim(), heading: head.replace(/^\[!imported\|[^\]]*\][-+]? ?/, '') };
}

const sourceOf = (info: string) => info.split('|')[0] ?? '';

export const readBlocks = (content: string): (Kept & { heading: string })[] => Array.from(content.matchAll(BLOCK), ([block, info = '']) => parseBlock(block, info));
export const withoutBlocks = (content: string): string => content.replace(BLOCK, '');

// The name a field already has in the block, written when Obsidian was in another language. Else the first one.
export function nameInBlock(content: string, source: string, names: string[]): string {
	const from = cleanName(source);
	const [block, info = ''] = Array.from(content.matchAll(BLOCK)).find(([, name = '']) => sourceOf(name) === from) ?? [];
	const own = new Set(block === undefined ? [] : parseBlock(block, info).fields.map(([name]) => name));
	const { fields } = readMarks(info.slice(from.length + 1));
	return names.find(name => own.has(name)) ?? names.find(name => fields.has(markOf(name))) ?? names[0] ?? '';
}

// ---- Both changed ----

export type Answer = 'mine' | 'theirs' | 'both';
// name: the field, empty for a paragraph. mine: empty when the user removed it.
export interface Conflict { key: string; name: string; mine: string; theirs: string }
// quoted: a comment written in the text of the note, which leaves the block
export interface BlockOptions { quoted?: string; answers?: ReadonlyMap<string, Answer> }

export const joinValues = (mine: string, theirs: string) => `${mine} / ${theirs}`;

// Without an answer nothing of the user is lost
export const usualAnswer = ({ name, mine }: Conflict): Answer => name || !mine ? 'mine' : 'both';

// "Seen at the Rex." and "seen at the Rex" say the same
const tokens = (text: string) => flat(text).toLowerCase().split(' ').map(word => word.replace(/^[.,;:!?…]+|[.,;:!?…]+$/g, '')).filter(Boolean);
function hasAll(text: string, part: string): boolean {
	const inner = tokens(part);
	return inner.length > 0 && ` ${tokens(text).join(' ')} `.includes(` ${inner.join(' ')} `);
}
function likeness(a: string, b: string): number {
	const [first, second] = [new Set(tokens(a)), new Set(tokens(b))];
	return 2 * Array.from(first).filter(word => second.has(word)).length / (first.size + second.size || 1);
}
// The marks that are the beginning or the end of the text: something was only added to them
function basesOf(text: string, marks: ReadonlySet<string>): string[] {
	const words = flat(text).split(' ');
	return words.slice(1).flatMap((_, i) => [words.slice(0, i + 1), words.slice(i + 1)]).flatMap(part => {
		const bare = part.join(' ').replace(/[.,;:!?…]+$/, '');
		return [part.join(' '), bare, `${bare}.`].map(markOf).filter(mark => marks.has(mark));
	});
}
// What to do when both changed: null when only the user can tell
function settle(mine: string, theirs: string, base: ReadonlySet<string>): 'mine' | 'theirs' | null {
	if (hasAll(mine, theirs)) return 'mine';
	// Longer is not enough: the user may have cut it on purpose
	return hasAll(theirs, mine) && basesOf(mine, base).length > 0 ? 'theirs' : null;
}
// Three words in common at the beginning or at the end
function sharesEdge(a: string, b: string): boolean {
	const [first, second] = [tokens(a), tokens(b)];
	return Math.min(first.length, second.length) > 2 && [[0, 3], [-3]].some(([start, end]) => first.slice(start, end).join(' ') === second.slice(start, end).join(' '));
}
// Takes the text most like this one out of the list. gone: what they may both come from.
function takeClosest(texts: string[], text: string, least: number, gone: ReadonlySet<string> = new Set()): string | undefined {
	const bases = basesOf(text, gone);
	const scores = texts.map(other => hasAll(other, text) || hasAll(text, other) || basesOf(other, gone).some(base => bases.includes(base)) ? 1 : Math.max(likeness(other, text), gone.size > 0 && sharesEdge(other, text) ? least : 0));
	const best = Math.max(0, ...scores);
	return best >= least ? texts.splice(scores.indexOf(best), 1)[0] : undefined;
}

interface Merge { block: string; own: Kept & { heading: string }; fields: Map<string, string>; text: string; marks: Marks; conflicts: Conflict[]; isAnswered: boolean }

// What the user wrote, changed or removed in the block stays that way. The rest follows the source.
function merge(content: string, kept: Kept, { quoted = '', answers = new Map<string, Answer>() }: BlockOptions): Merge | null {
	const from = cleanName(kept.from);
	const [block, info = ''] = Array.from(content.matchAll(BLOCK)).find(([, name = '']) => sourceOf(name) === from) ?? [];
	if (block === undefined) return null;
	const own = parseBlock(block, info);
	const marks = readMarks(info.slice(from.length + 1));
	const conflicts: Conflict[] = [];
	let isAnswered = false;
	const ask = (conflict: Conflict): Answer | null => {
		conflicts.push(conflict);
		const answer = answers.get(conflict.key) ?? null;
		if (answer) isAnswered = true;
		return answer;
	};

	const fields = new Map(own.fields);
	for (const [name, value] of kept.fields) {
		const id = markOf(name);
		const base = marks.fields.get(id);
		const mine = fields.get(name);
		if (base === markOf(value)) continue;
		// Without a mark nobody knows who wrote it: the source decides
		if (base !== undefined && (mine === undefined || (markOf(mine) !== base && flat(mine) !== flat(value)))) {
			const answer = (mine === undefined ? null : settle(mine, value, new Set([base]))) ?? ask({ key: `field-${id}`, name, mine: mine ?? '', theirs: value });
			// Not asked yet: the next import will
			if (!answer) continue;
			if (answer !== 'mine') fields.set(name, answer === 'both' && mine ? joinValues(mine, value) : value);
		} else fields.set(name, value);
		marks.fields.set(id, markOf(value));
	}

	const moved = new Set(paragraphs(quoted).map(flat));
	paragraphs(quoted).forEach(part => marks.parts.delete(markOf(part)));
	const all = paragraphs(own.text);
	const parts = all.filter(part => !moved.has(flat(part)));
	let isMoved = parts.length < all.length;
	const given = paragraphs(kept.text);
	const current = new Set(given.map(flat));
	const known = new Set(parts.map(flat));
	// Brought in once, and now neither here nor there: both changed it
	const present = new Set([...parts, ...given].map(markOf));
	const gone = new Set(Array.from(marks.parts).filter(mark => !present.has(mark)));
	const others = parts.filter(part => !HEADING.test(part) && !current.has(flat(part)));
	const old = others.filter(part => marks.parts.has(markOf(part)));
	const mine = others.filter(part => !marks.parts.has(markOf(part)));
	const added: string[] = [];
	const replace = (before: string, ...after: string[]) => { parts.splice(parts.indexOf(before), 1, ...after); isMoved = true; };
	// The version before is no longer waited for
	const forget = () => { if (gone.size === 1) gone.forEach(mark => marks.parts.delete(mark)); };
	for (const part of given) {
		const id = markOf(part);
		if (known.has(flat(part)) || marks.parts.has(id)) {
			marks.parts.add(id);
			continue;
		}
		const isHeading = HEADING.test(part);
		// Only the source changed
		const before = isHeading ? undefined : takeClosest(old, part, 0.6);
		const user = isHeading || before !== undefined || gone.size === 0 ? undefined : takeClosest(mine, part, 0.5, gone);
		if (before !== undefined) {
			replace(before, part);
			marks.parts.delete(markOf(before));
		} else if (user !== undefined) {
			const conflict: Conflict = { key: `text-${id}`, name: '', mine: user, theirs: part };
			const answer = settle(user, part, gone) ?? ask(conflict) ?? usualAnswer(conflict);
			if (answer !== 'mine') replace(user, ...(answer === 'both' ? [user] : []), part);
			if (answer === 'theirs') forget();
		} else if (!isHeading && basesOf(part, gone).length > 0) {
			const answer = ask({ key: `text-${id}`, name: '', mine: '', theirs: part });
			if (!answer) continue;
			if (answer !== 'mine') added.push(part);
		} else added.push(part);
		marks.parts.add(id);
	}
	return { block, own, fields, text: [isMoved ? parts.join('\n\n') : own.text, ...added].filter(Boolean).join('\n\n'), marks, conflicts, isAnswered };
}

// What only the user can settle
export const conflictsOf = (content: string, kept: Kept): Conflict[] => merge(content, kept, {})?.conflicts ?? [];

// Null when the note already has everything. before is empty for a first import, after when nothing is left.
export function putBlock(content: string, kept: Kept, heading: string, options: BlockOptions = {}): { before: string; after: string } | null {
	const merged = merge(content, kept, options);
	if (!merged) return kept.fields.length > 0 || kept.text ? { before: '', after: writeBlock(kept, heading) } : null;
	const { block, own, fields, text, marks, isAnswered } = merged;
	if (!isAnswered && text === own.text && own.fields.length === fields.size && own.fields.every(([name, value]) => fields.get(name) === value)) return null;
	if (fields.size === 0 && !text) return { before: block, after: '' };
	const eol = block.includes('\r\n') ? '\r\n' : '\n';
	return { before: block, after: writeBlock({ from: own.from, fields: Array.from(fields), text }, own.heading || heading, marks).replace(/\n/g, eol) };
}

// label: the name of a field in the language of the user. comment: one without a day, that is not written elsewhere.
export function keptOf(title: ImportedTitle, label: (name: typeof EXTRAS[number]) => string, comment = ''): Kept {
	const isKnown = (name: string): name is typeof EXTRAS[number] => (EXTRAS as readonly string[]).includes(name);
	// The number of times has its own property
	const named = title.extras.filter(({ name }) => name !== 'timesSeen').map(({ name, value }): [string, string] => [cleanName(isKnown(name) ? label(name) : name).replace(/:/g, ' ').trim(), value]);
	// A field is one line
	const isLong = ([, value]: [string, string]) => value.includes('\n');
	return { from: title.from, fields: named.filter(field => !isLong(field)), text: [comment, ...named.filter(isLong).map(([name, value]) => `**${name}**\n${value}`), title.text].filter(Boolean).join('\n\n') };
}
