// Reads the pages of Wikiquote. They are written by hand: what is not clearly a line of the title is left out.
export type QuoteLanguage = 'fr' | 'en';
export interface QuoteLine { speaker: string; text: string }
// One line, or a short exchange
export interface FoundQuote { lines: QuoteLine[]; text: string }
export interface SeasonPage { page: string; label: string }

const MAX_LENGTH = 700;
const MAX_EXCHANGE = 6;
// In a long conversation, "What?" alone means nothing
const MIN_ALONE = 25;

const IGNORED = /^(?:cast|casting|crew|distribution|about|taglines?|slogans?|accroches?|see also|voir aussi|external links?|liens? externes?|references?|références?|notes?|sources?|bibliograph\S*|articles? connexes?|autour|reviews?|critics?|critical|critiques?|seasons?|saisons?|quotes about|quotations? about|(?:citations?|répliques?) (?:sur|au sujet|à propos))(?:\s|$|[^\p{L}\p{N}])/iu;
const GENERIC = /^(?:dialogues?|quotes?|quotations?|citations?|répliques?|others?|other characters|autres?|various|divers|unsorted|exchanges?|échanges?|miscellaneous|multiple characters|film|movie)(?:\s|$|[^\p{L}\p{N}])/iu;
const FILM_SOURCE = /^(?:film|série|épisode|télé|tv|émission)/i;

// Marks that no page contains
const SPEAKER = '\uE000';
const UNKNOWN = '\uE001';
const ENTITIES: Record<string, string> = { nbsp: ' ', thinsp: ' ', ndash: '–', mdash: '—', hellip: '…', amp: '&', quot: '"', apos: '’', lt: '<', gt: '>', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', oelig: 'œ' };

function decode(text: string): string {
	return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, decimal?: string, hex?: string, name?: string) => {
		if (name) return ENTITIES[name.toLowerCase()] ?? all;
		const code = decimal ? Number(decimal) : parseInt(hex ?? '', 16);
		return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
	});
}

// The parameters of a template, not those of the templates and links inside
function splitParameters(text: string): string[] {
	const parts = [''];
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const pair = text.slice(i, i + 2);
		if (pair === '{{' || pair === '[[' || pair === '}}' || pair === ']]') {
			depth += pair === '{{' || pair === '[[' ? 1 : -1;
			parts[parts.length - 1] += pair;
			i++;
		} else if (text[i] === '|' && depth === 0) parts.push('');
		else parts[parts.length - 1] += text[i] ?? '';
	}
	return parts;
}

function readTemplate(content: string): string {
	const [rawName = '', ...parameters] = content.split('|');
	const name = rawName.trim().toLowerCase();
	const values = parameters.filter(value => !/^\s*\w+\s*=/.test(value));
	if (name === 'personnage') return SPEAKER + (values[0] ?? '').trim() + SPEAKER;
	if (['w', 'wp', 'lang', 'langue', 'abbr'].includes(name)) return values[name === 'abbr' ? 0 : values.length - 1]?.trim() ?? '';
	if (['e', 'er', 'exp'].includes(name)) return values[0]?.trim() ?? (name === 'er' ? 'er' : 'e');
	if (['sic', 'refnec', 'référence nécessaire', 'citation needed', 'fact', 'clear'].includes(name)) return '';
	if (name === '\'' || name === '’') return '’';
	return UNKNOWN;
}

// Keeps the line breaks and the marks of the speakers
export function cleanWikitext(source: string): string {
	let text = source.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
	for (let before = ''; before !== text;) {
		before = text;
		text = text.replace(/\{\{([^{}]*)\}\}/g, (_, content: string) => readTemplate(content));
	}
	text = text
		.replace(/\[\[(?:file|image|fichier|category|catégorie):[^\]]*\]\]/gi, '')
		.replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1')
		.replace(/\[https?:\/\/\S+\s*([^\]]*)\]/g, '$1')
		// What the actors do: in italics, between brackets. "[...]" is a cut, it stays.
		.replace(/''+\s*(?:\[[^\]]*\]|\([^)]*\))\s*''+/g, ' ')
		.replace(/\[\s*''+[^\]]*''+\s*\]|\(\s*''+[^)]*''+\s*\)/g, ' ')
		.replace(/'{2,}/g, '')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/?[a-z][^>]*>/gi, '');
	return decode(text).replace(/[^\S\n]+/g, ' ').replace(/ (?=[,.](?!\.))/g, '').replace(/ ?\n ?/g, '\n').trim();
}

const isBroken = (text: string) => text.includes(UNKNOWN) || /\{\{|\}\}|\[\[|\]\]|^[|!]/.test(text);
const flatten = (text: string) => text.replace(/\s+/g, ' ').trim();

function toQuotes(lines: QuoteLine[], language: QuoteLanguage): FoundQuote[] {
	const spoken = lines.map(({ speaker, text }) => ({ speaker: flatten(speaker), text: flatten(text) })).filter(({ text }) => /\p{L}/u.test(text));
	if (spoken.length === 0 || spoken.some(({ speaker, text }) => isBroken(speaker) || isBroken(text))) return [];
	const [first] = spoken;
	if (spoken.length === 1 && first) return first.text.length <= MAX_LENGTH ? [{ lines: spoken, text: first.text }] : [];
	const colon = language === 'fr' ? ' : ' : ': ';
	const text = spoken.map(line => line.speaker ? line.speaker + colon + line.text : line.text).join(' — ');
	if (spoken.length <= MAX_EXCHANGE && text.length <= MAX_LENGTH) return [{ lines: spoken, text }];
	return spoken.filter(line => line.text.length >= MIN_ALONE).flatMap(line => toQuotes([line], language));
}

interface Section { speaker: string; isIgnored: boolean; body: string }

// A heading is the name of a character, except in the page of a season where it is an episode
function readSections(wikitext: string, isSeason: boolean): Section[] {
	const sections: Section[] = [];
	let ignoredLevel = Infinity;
	let section: Section = { speaker: '', isIgnored: true, body: '' };
	for (const line of wikitext.split('\n')) {
		const heading = /^(={2,6})\s*(.+?)\s*\1\s*$/.exec(line);
		if (!heading) {
			section.body += `${line}\n`;
			continue;
		}
		const level = heading[1]?.length ?? 2;
		const name = flatten(cleanWikitext(heading[2] ?? ''));
		if (level <= ignoredLevel) ignoredLevel = IGNORED.test(name) ? level : Infinity;
		const isName = !isSeason && !GENERIC.test(name) && !/[\d[\]]/.test(name) && !isBroken(name);
		section = { speaker: isName ? name : '', isIgnored: ignoredLevel !== Infinity, body: '' };
		sections.push(section);
	}
	return sections.filter(({ isIgnored }) => !isIgnored);
}

// {{citation|citation={{Personnage|Driss}} : Pas de bras, pas de chocolat !|langue=fr}}
function readFrench({ body, speaker }: Section): FoundQuote[] {
	const quotes: FoundQuote[] = [];
	const start = /\{\{\s*citation\s*\|/gi;
	for (let match = start.exec(body); match; match = start.exec(body)) {
		let depth = 1;
		let end = match.index + match[0].length;
		while (end < body.length && depth > 0) {
			const pair = body.slice(end, end + 2);
			if (pair === '{{') depth++;
			if (pair === '}}') depth--;
			end += pair === '{{' || pair === '}}' ? 2 : 1;
		}
		if (depth > 0) break;
		start.lastIndex = end;
		// The page of a film can also quote the book
		const source = /^\s*\{\{\s*Réf\s+([^|}\s]+)/i.exec(body.slice(end));
		if (source && !FILM_SOURCE.test(source[1] ?? '')) continue;
		const parameters = splitParameters(body.slice(match.index + match[0].length, end - 2));
		const named = parameters.map(parameter => /^\s*(?:citation|1)\s*=([\s\S]*)$/i.exec(parameter)?.[1]).find(value => value !== undefined);
		const content = cleanWikitext(named ?? parameters.find(parameter => !/^\s*[\p{L}\d]+\s*=/u.test(parameter)) ?? '');
		const lines: QuoteLine[] = [];
		for (const line of content.split('\n')) {
			const spoken = /^[\s—–-]*\uE000([^\uE000]*)\uE000\s*(?:\([^)]*\)|,[^:]*)?\s*:?([\s\S]*)$/.exec(line);
			const last = lines[lines.length - 1];
			if (spoken) lines.push({ speaker: spoken[1] ?? '', text: spoken[2] ?? '' });
			else if (last) last.text += ` ${line}`;
			else if (line.trim()) lines.push({ speaker, text: line });
		}
		const isUnclear = lines.some(({ text }) => text.includes(SPEAKER));
		if (!isUnclear) quotes.push(...toQuotes(lines, 'fr'));
	}
	return quotes;
}

// "* A line" under the name of a character, ":'''Cobb''': A line" in a dialogue
function readEnglish({ body, speaker }: Section): FoundQuote[] {
	const quotes: FoundQuote[] = [];
	let exchange: QuoteLine[] = [];
	const finish = () => {
		quotes.push(...toQuotes(exchange, 'en'));
		exchange = [];
	};
	for (const line of body.split('\n')) {
		const spoken = /^[:*\s]*'''(?!')(.+?)'''(.*)$/.exec(line);
		const before = spoken?.[1]?.trim() ?? '';
		// The colon can be inside the bold, or after what the character does
		const after = spoken ? /^\s*(?:''+\s*[[(].*?[\])]\s*''+|\[[^\]]*\]|\([^)]*\))?\s*:(.*)$/.exec(spoken[2] ?? '')?.[1] ?? (before.endsWith(':') ? spoken[2] : undefined) : undefined;
		if (after !== undefined) {
			if (/^\s*\*/.test(line)) finish();
			exchange.push({ speaker: cleanWikitext(before).replace(/\s*[[(].*$/, '').replace(/\s*:$/, ''), text: cleanWikitext(after) });
			continue;
		}
		// Between two lines of a dialogue, what happens on screen
		if (/^:+\s*(?:''+\s*[[(]|[[(])/.test(line)) continue;
		finish();
		const bullet = /^\*(?![*:#])\s*(.+)$/.exec(line);
		if (bullet) quotes.push(...toQuotes([{ speaker, text: cleanWikitext(bullet[1] ?? '') }], 'en'));
	}
	finish();
	return quotes;
}

export function readQuotePage(wikitext: string, language: QuoteLanguage, isSeason = false): FoundQuote[] {
	const read = language === 'fr' ? readFrench : readEnglish;
	const seen = new Set<string>();
	return readSections(wikitext, isSeason).flatMap(read).filter(({ text }) => !seen.has(text) && seen.add(text));
}

// The page of a long show only lists its seasons: [[Breaking Bad (season 1)|Season 1]]
export function readSeasonPages(wikitext: string): SeasonPage[] {
	const pages = new Map<string, SeasonPage>();
	for (const [, target = '', label = ''] of wikitext.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g)) {
		const season = /[(/]\s*((?:seasons?|saison)\s+\d[^)]*)\)?\s*$/i.exec(target);
		if (season && !pages.has(target)) pages.set(target, { page: target.trim(), label: cleanWikitext(label) || season[1] || target });
	}
	return Array.from(pages.values());
}
