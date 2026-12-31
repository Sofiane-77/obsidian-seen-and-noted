// Reads the pages of Wikiquote. They are written by hand: what is not clearly a line of the title is left out.
// The languages whose pages are read here. The others are only linked: Portuguese pages, for example, mostly quote critics.
export const QUOTE_LANGUAGES = ['en', 'fr', 'de', 'es', 'it', 'pl', 'tr', 'ru'] as const;
export type QuoteLanguage = typeof QUOTE_LANGUAGES[number];
export const isQuoteLanguage = (code: unknown): code is QuoteLanguage => (QUOTE_LANGUAGES as readonly unknown[]).includes(code);
export interface QuoteLine { speaker: string; text: string }
// One line, or a short exchange
export interface FoundQuote { lines: QuoteLine[]; text: string }
export interface SeasonPage { page: string; label: string }

const MAX_LENGTH = 700;
const MAX_EXCHANGE = 6;
// In a long conversation, "What?" alone means nothing
const MIN_ALONE = 25;

const heading = (...words: string[]) => new RegExp(`^(?:${words.join('|')})(?:\\s|$|[^\\p{L}\\p{N}])`, 'iu');
// What is not a line of the title
const IGNORED = heading(
	'cast|casting|crew|about|taglines?|see also|external links?|references?|notes?|sources?|bibliograph\\S*|reviews?|critics?|critical|seasons?|quotes about|quotations? about',
	'distribution|slogans?|accroches?|voir aussi|liens? externes?|références?|articles? connexes?|autour|critiques?|saisons?|(?:citations?|répliques?) (?:sur|au sujet|à propos)',
	'filminfo|serieninfo|besetzung|weblinks?|siehe auch|einzelnachweise|quellen?|(?:zitate )?über',
	'reparto|elenco|referencias|véase también|enlaces? externos?|notas|bibliografía|lemas?|(?:citas|frases) (?:sobre|acerca)|sobre',
	'altri progetti|voci correlate|collegamenti esterni|bibliografia|doppiaggio|frasi promozionali|stagioni|(?:citazioni|frasi) su(?:l|lla|lle|i|gli|ll)?',
	'zobacz też|przypisy|linki zewnętrzne|obsada|twórcy|autorzy|o \\S.*|(?:cytaty|wypowiedzi) o|sezony|tagline',
	'oyuncular|dış bağlantılar|ayrıca bakınız|kaynakça|kaynaklar|notlar|sezonlar|film hakkında|hakkında|sloganlar',
	'ссылки|примечания|см\\. также|теглайны?|слоганы?|об? \\S.*|(?:цитаты|отзывы) о|в ролях|актёры|создатели|литература',
);
// Not the name of a character
const GENERIC = heading(
	'dialogues?|quotes?|quotations?|others?|other characters|various|unsorted|exchanges?|miscellaneous|multiple characters|film|movie',
	'citations?|répliques?|autres?|divers|échanges?',
	'zitate?|dialoge?|sonstige[sr]?|andere|weitere|diverse|verschiedene[s]?',
	'citas?|frases?|diálogos?|otros|otras|varios',
	'frasi|dialoghi|dialogo|citazioni|altri|altre|altro|incipit|explicit|esclamazioni|monologhi',
	'wypowiedzi|dialogi?|cytaty|inne|inni|pozostali|różne',
	'diyaloglar|diyalog|sözler|replikler|alıntılar|diğer|diğerleri|açılış|deyişler',
	'цитаты|фразы|сериал|фильм|диалоги?|другие|прочие|разное|остальные|монологи|реплики|эпизодические',
);
const FILM_SOURCE = /^(?:film|série|épisode|télé|tv|émission)/i;

// "Breaking Bad (season 1)", but not "Gra o tron (serial telewizyjny)"
const SEASON = /[(/]\s*([^()/]*(?:season|saison|staffel|temporada|stagione|sezon|seria(?!l)|сезон)[^()/]*)\)?\s*$/iu;
const SEASON_NUMBER = /\d|prima|seconda|terza|quarta|quinta|sesta|settima|ottava|nona|decima|[a-z]+esima/i;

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
	if (name === 'ndr') return ' ';
	if (name === 'comment' || name === 'comm') return values[0]?.trim() ?? '';
	if (/^lang-\w+$/.test(name)) return values[0]?.trim() ?? '';
	if (['w', 'wp', 'lang', 'langue', 'abbr'].includes(name)) return values[name === 'abbr' ? 0 : values.length - 1]?.trim() ?? '';
	if (['e', 'er', 'exp'].includes(name)) return values[0]?.trim() ?? (name === 'er' ? 'er' : 'e');
	if (['sic', 'refnec', 'référence nécessaire', 'citation needed', 'fact', 'clear'].includes(name)) return '';
	if (name === '\'' || name === '’') return '’';
	return UNKNOWN;
}

// Keeps the line breaks and the marks of the speakers
export function cleanWikitext(source: string): string {
	let text = source.replace(/<!--[\s\S]*?-->/g, '').replace(/\(\{\{lang-[^{}]*\}\}\)/gi, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
	for (let before = ''; before !== text;) {
		before = text;
		text = text.replace(/\{\{([^{}]*)\}\}/g, (_, content: string) => readTemplate(content));
	}
	text = text
		.replace(/\[\[(?:file|image|fichier|category|catégorie|plik|bild|datei|dosya|archivo|imagen|файл|изображение|immagine):[^\]]*\]\]/gi, '')
		.replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1')
		.replace(/\[https?:\/\/\S+\s*([^\]]*)\]/g, '$1')
		// What the actors do: in italics, between brackets. "[...]" is a cut, it stays.
		.replace(/''+\s*(?:\[[^\]]*\]|\([^)]*\))\s*''+/g, ' ')
		.replace(/\[\s*''+[^\]]*''+\s*\]|\(\s*''+[^)]*''+\s*\)/g, ' ')
		.replace(/'{2,}/g, '')
		.replace(/<\/?br\s*\/?>/gi, '\n')
		.replace(/<\/?[a-z][^>]*>/gi, '');
	return decode(text).replace(/[^\S\n]+/g, ' ').replace(/ (?=[,.](?!\.))/g, '').replace(/ ?\n ?/g, '\n').trim();
}

const isBroken = (text: string) => text.includes(UNKNOWN) || /\{\{|\}\}|\[\[|\]\]|^[|!]/.test(text);
// The marks around a whole line, as in "Hasta la vista."
const AROUND = /^(?:"([^"]*)"|“([^”]*)”|„([^“”]*)[“”]|«([^»]*)»)[.]?$/;
const withoutMarks = (text: string) => AROUND.exec(text)?.slice(1).find(inside => inside !== undefined)?.trim() ?? text;
const flatten = (text: string) => text.replace(/\s+/g, ' ').trim();

function toQuotes(lines: QuoteLine[], language: QuoteLanguage): FoundQuote[] {
	const spoken = lines.map(({ speaker, text }) => ({ speaker: flatten(speaker), text: language === 'fr' || language === 'en' ? flatten(text) : withoutMarks(flatten(text).replace(/^(?::|\.(?!\.))\s*|<$/g, '')) })).filter(({ text }) => /\p{L}/u.test(text));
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
		const isName = !isSeason && !GENERIC.test(name) && !/[\d[\]]/.test(name) && !/^[«"“„][^»"”]*[»"”]$/.test(name) && !isBroken(name);
		section = { speaker: isName ? name : '', isIgnored: ignoredLevel !== Infinity, body: '' };
		sections.push(section);
	}
	return sections.filter(({ isIgnored }) => !isIgnored);
}

// The content of each {{citation|…}}, with what follows it
function readTemplates(body: string, name: string): { parameters: string[]; after: string }[] {
	const found: { parameters: string[]; after: string }[] = [];
	const start = new RegExp(`\\{\\{\\s*${name}\\s*\\|`, 'gi');
	for (let match = start.exec(body); match; match = start.exec(body)) {
		const from = match.index + match[0].length;
		let depth = 1;
		let end = from;
		while (end < body.length && depth > 0) {
			const pair = body.slice(end, end + 2);
			if (pair === '{{') depth++;
			if (pair === '}}') depth--;
			end += pair === '{{' || pair === '}}' ? 2 : 1;
		}
		if (depth > 0) break;
		start.lastIndex = end;
		found.push({ parameters: splitParameters(body.slice(from, end - 2)), after: body.slice(end) });
	}
	return found;
}

function readParameter(parameters: string[], names: string): string {
	const named = new RegExp(`^\\s*(?:${names})\\s*=([\\s\\S]*)$`, 'i');
	return parameters.map(parameter => named.exec(parameter)?.[1]).find(value => value !== undefined)
		?? parameters.find(parameter => !/^\s*[\p{L}\d]+\s*=/u.test(parameter)) ?? '';
}

// {{citation|citation={{Personnage|Driss}} : Pas de bras, pas de chocolat !|langue=fr}}
function readFrench({ body, speaker }: Section): FoundQuote[] {
	const quotes: FoundQuote[] = [];
	for (const { parameters, after } of readTemplates(body, 'citation')) {
		// The page of a film can also quote the book
		const source = /^\s*\{\{\s*Réf\s+([^|}\s]+)/i.exec(after);
		if (source && !FILM_SOURCE.test(source[1] ?? '')) continue;
		const lines: QuoteLine[] = [];
		for (const line of cleanWikitext(readParameter(parameters, 'citation|1')).split('\n')) {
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

// Polish pages explain a line under it: '''Opis''': …
const NOT_A_NAME = /^(?:opis|źródło|uwagi?|zobacz też)\s*:?$/i;

// '''Cobb''': A line. The colon can be inside the bold, or after what the character does.
function readSpoken(line: string): QuoteLine | undefined {
	const spoken = /^[:*\s—–-]*'''(?!')(.+?)'''(.*)$/.exec(line);
	const before = spoken?.[1]?.trim() ?? '';
	if (!spoken || NOT_A_NAME.test(before)) return undefined;
	const after = /^\s*(?:''+\s*[[(].*?[\])]\s*''+|\[[^\]]*\]|\([^)]*\))?\s*:(.*)$/.exec(spoken[2] ?? '')?.[1] ?? (before.endsWith(':') ? spoken[2] : undefined);
	return after === undefined ? undefined : { speaker: cleanWikitext(before).replace(/\s*[[(].*$/, '').replace(/\s*:$/, ''), text: cleanWikitext(after) };
}

// {{Q|'''Уолт''': Беги.|Комментарий=12 серия}}, or the lists of the other languages
function readRussian(section: Section): FoundQuote[] {
	const templates = readTemplates(section.body, 'q');
	if (templates.length === 0) return readLists(section, 'ru');
	return templates.flatMap(({ parameters }) => {
		const author = flatten(cleanWikitext(readParameter(parameters.filter(parameter => /^\s*автор\s*=/i.test(parameter)), 'автор')));
		const lines: QuoteLine[] = [];
		for (const line of readParameter(parameters, 'цитата|текст|1').replace(/<\/?br\s*\/?>/gi, '\n').split('\n')) {
			const spoken = readSpoken(line);
			const text = cleanWikitext(line);
			const last = lines[lines.length - 1];
			if (spoken) lines.push(spoken);
			// "— Да? — Нет.": two characters without their names
			else if (last && !/^[—–-]\s/.test(text)) last.text += ` ${text}`;
			else if (text) lines.push({ speaker: lines.length === 0 && !/^[—–-]\s/.test(text) ? author || section.speaker : '', text: text.replace(/^[—–-]\s+/, '') });
		}
		return toQuotes(lines, 'ru');
	});
}

// "* A line" under the name of a character, ":'''Cobb''': A line" in a dialogue
function readLists({ body, speaker }: Section, language: QuoteLanguage): FoundQuote[] {
	const quotes: FoundQuote[] = [];
	let exchange: QuoteLine[] = [];
	const finish = () => {
		quotes.push(...toQuotes(exchange, language));
		exchange = [];
	};
	// Italian: a whole dialogue in one bullet, and what the actors do in {{NDR|…}}
	const lines = body.replace(/\{\{NDR\|(?:[^{}]|\{\{[^{}]*\}\})*\}\}/gi, ' ').replace(/<br\s*\/?>\s*(?=''')/gi, '\n').split('\n');
	for (const [i, line] of lines.entries()) {
		const spoken = readSpoken(line);
		if (spoken) {
			if (/^\s*\*/.test(line)) finish();
			exchange.push(spoken);
			continue;
		}
		// Between two lines of a dialogue, what happens on screen
		if (/^:+\s*(?:''+\s*[[(]|[[(])/.test(line)) continue;
		finish();
		const bullet = /^\*(?![*:#])\s*(.+)$/.exec(line)?.[1];
		// The list of the seasons
		if (!bullet || SEASON.test(/^\[\[([^\]|]*)[^\]]*\]\][\s.]*$/.exec(bullet)?.[1] ?? '')) continue;
		if (language === 'es') quotes.push(...readSpanish(bullet, lines.slice(i + 1), speaker));
		else if (language === 'it') quotes.push(...toQuotes([readItalian(bullet, speaker)], language));
		else quotes.push(...toQuotes([{ speaker, text: cleanWikitext(bullet) }], language));
	}
	finish();
	return quotes;
}

// * I giorni in cui ricordo. ('''Ringo''')
function readItalian(bullet: string, speaker: string): QuoteLine {
	const [, text, name] = /^(.*)\(\s*'''(.+?)'''(?:[^()]|\([^()]*\))*\)[\s.]*$/.exec(bullet) ?? [];
	return { speaker: name ? cleanWikitext(name) : speaker, text: cleanWikitext(text ?? bullet) };
}

// * "A line", then who says it under it: **''Hipólito''. A dialogue goes on with ":- ".
function readSpanish(bullet: string, next: string[], speaker: string): FoundQuote[] {
	if (/^["“«]?\s*[-–—]/.test(bullet)) {
		const end = next.findIndex(line => !/^:+\s*[-–—]/.test(line));
		const spoken = [bullet, ...next.slice(0, end < 0 ? undefined : end)];
		return toQuotes(spoken.map(line => ({ speaker: '', text: cleanWikitext(line).replace(/^[:\s"“«]*[-–—]\s*/, '').replace(/["”»]$/, '') })), 'es');
	}
	let text = cleanWikitext(bullet);
	let name = speaker;
	for (const line of next) {
		if (!line.startsWith('**')) break;
		text = /^\*\*\s*Traducción:\s*(.+)$/i.exec(line)?.[1] ?? text;
		name = /^\*\*\s*''+\s*([^',.:]+?)[\s.]*''+/.exec(line)?.[1] ?? name;
	}
	return toQuotes([{ speaker: cleanWikitext(name), text: cleanWikitext(text) }], 'es');
}

export function readQuotePage(wikitext: string, language: QuoteLanguage, isSeason = false): FoundQuote[] {
	const read = (section: Section) => language === 'fr' ? readFrench(section) : language === 'ru' ? readRussian(section) : readLists(section, language);
	const seen = new Set<string>();
	const quotes = readSections(wikitext, isSeason).flatMap(read);
	// A few short pages are a list without any heading
	if (quotes.length === 0 && language !== 'fr' && language !== 'en' && readSeasonPages(wikitext).length === 0) {
		let intro = wikitext.split(/^==/m)[0] ?? '';
		for (let before = ''; before !== intro;) {
			before = intro;
			intro = intro.replace(/\{\{[^{}]*\}\}/g, '');
		}
		quotes.push(...readLists({ speaker: '', isIgnored: false, body: intro }, language));
	}
	return quotes.filter(({ text }) => !seen.has(text) && seen.add(text));
}

// The page of a long show only lists its seasons: [[Breaking Bad (season 1)|Season 1]]
export function readSeasonPages(wikitext: string): SeasonPage[] {
	const pages = new Map<string, SeasonPage>();
	for (const [, target = '', label = ''] of wikitext.matchAll(/\[\[([^\]|#]+)(?:\|([^\]]*))?\]\]/g)) {
		const season = SEASON.exec(target)?.[1]?.trim();
		if (season && SEASON_NUMBER.test(season) && !pages.has(target)) pages.set(target, { page: target.trim(), label: cleanWikitext(label) || season });
	}
	return Array.from(pages.values());
}
