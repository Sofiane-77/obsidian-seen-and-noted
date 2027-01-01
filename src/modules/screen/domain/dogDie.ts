import { parseDate, toLocalDate } from './dates';
import { type MediaType } from './media';
import { toText, type Frontmatter } from './frontmatter';
import { normalize } from './text';
import { joinWarnings, readWarnings, WARNING_SUBJECTS, warningName } from './warnings';

// What the visitors of DoesTheDogDie voted about a title. Votes, not facts: they are always shown with their numbers.
export interface Vote { id: number; name: string; yes: number; no: number }
export interface Topic { id: number; name: string }
export interface Item { id: number; name: string; year: number | null; type: MediaType | null; imdbId: string; tmdbId: number | null }
export const VERDICTS = ['yes', 'mixed', 'few', 'no'] as const;
export type Verdict = typeof VERDICTS[number];
export interface SubjectVotes { subject: string; verdict: Verdict; votes: Vote[] }

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const objects = (value: unknown): Json[] => (Array.isArray(value) ? value : isObject(value) && Array.isArray(value['items']) ? value['items'] : []).filter(isObject);
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
// Some of their answers write numbers as texts
const count = (value: unknown): number | null => {
	const number = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
	return Number.isInteger(number) && number >= 0 ? number : null;
};

export function readItems(json: unknown): Item[] {
	return objects(json).flatMap(item => {
		const id = count(item['id']);
		const type = text(item['itemTypeName']) || text((item['itemType'] as Json | undefined)?.['name']);
		return !id ? [] : [{ id, name: text(item['name']), year: count(item['releaseYear']), type: /^movie/i.test(type) ? 'Movie' as const : /\btv\b|show|series/i.test(type) ? 'Series' as const : null, imdbId: text(item['imdbId']), tmdbId: count(item['tmdbId']) || null }];
	});
}

// null: this is not an answer about a title
export function readVotes(json: unknown): Vote[] | null {
	if (!isObject(json) || !Array.isArray(json['topicItemStats'])) return null;
	const votes = new Map<number, Vote>();
	for (const stat of objects(json['topicItemStats'])) {
		const topic = isObject(stat['topic']) ? stat['topic'] : {};
		const [id, yes, no] = [count(stat['topicId'] ?? topic['id']), count(stat['yesSum']), count(stat['noSum'])];
		const name = text(stat['topicName']) || text(topic['name']);
		if (!id || !name || yes === null || no === null || yes + no === 0) continue;
		// A show has a line for itself, then unnamed ones for its episodes: its own has the most votes
		const known = votes.get(id);
		if (!known || yes + no > known.yes + known.no) votes.set(id, { id, name, yes, no });
	}
	return Array.from(votes.values());
}

// The show can be told without its episode: null
export interface ToldEpisode { season: number; episode: number | null }

// Where visitors say it happens. Often one person: a place to look at, never the full list.
export function readEpisodes(json: unknown): ToldEpisode[] {
	const told = new Map<string, ToldEpisode & { score: number }>();
	for (const rating of objects(json)) {
		const [season, episode, yes, no] = [count(rating['index1']), count(rating['index2']), count(rating['yes']), count(rating['no'])];
		// The others voted against this one
		if (!season || (typeof rating['voteSum'] === 'number' && rating['voteSum'] < 0)) continue;
		const key = `${season}-${episode || ''}`;
		const known = told.get(key) ?? { season, episode: episode || null, score: 0 };
		known.score += (yes ?? 0) - (no ?? 0);
		told.set(key, known);
	}
	return Array.from(told.values()).filter(({ score }) => score > 0).map(({ season, episode }) => ({ season, episode })).sort((a, b) => a.season - b.season || (a.episode ?? 0) - (b.episode ?? 0));
}

export function readTopics(json: unknown): Topic[] {
	return objects(json).flatMap(topic => {
		const [id, name] = [count(topic['id']), text(topic['name'])];
		return id && name ? [{ id, name }] : [];
	}).sort((a, b) => a.name.localeCompare(b.name));
}

const ANIMAL = '\\b(?:dog|cat|horse|pet|animal|bird|rabbit)s?\\b';
const CHILD = '\\b(?:child|children|kids?|minors?|baby|babies|infants?|toddlers?)\\b';
// Their subjects are finer than ours, and in English. The window of the settings shows which ones go together.
const PATTERNS: Record<string, RegExp> = {
	'Animal death': new RegExp(`${ANIMAL}.*\\b(?:die|dies|dying|killed|dead)\\b`),
	// How it was filmed is another matter
	'Animal cruelty': new RegExp(`${ANIMAL}.*\\b(?:abus|hurt|harm|injur|tortur|fight|mistreat|abandon)(?!.*\\bin the making)`),
	'Sexual violence': /\brap(?:e|ed|es|ist)\b|\bsexual(?:ly)? (?:assault|abus|harass|violen)|\bmolest|\bcoercion/,
	'Domestic violence': /\bdomestic|\b(?:spouse|partner|wife|husband|relationship)s?\b.*\babus|\babusive (?:partner|spouse|relationship)/,
	'Violence against children': new RegExp(`${CHILD}.*\\b(?:abus|hurt|harm|beat|molest|injur|abduct|kidnap)|\\babus(?:es|ive) (?:a (?:student|child)|parents?)|\\bcorporal punishment`),
	'Death of a child': new RegExp(`${CHILD}.*\\b(?:die|dies|dying|killed|dead)\\b`),
	Suicide: /\bsuicid|\b(?:kills?|hangs?) (?:them|him|her)sel/,
	'Self-harm': /\bself[- ]?(?:harm|injur|mutilat)|\bcuts? (?:them|him|her)sel/,
	'Death of a loved one': /\b(?:parent|mother|father|mom|dad|sibling|brother|sister|spouse|partner|wife|husband|family member|grandparent|friend|loved one)s?\b.*\b(?:die|dies|dying|death|killed)\b/,
	'Pregnancy loss': /\bmiscarr|\bstill-?b(?:orn|irth)|\bpregnan.*\b(?:loss|loses|lost)\b/,
	'Serious illness': /\bcancer|\bterminal|\b(?:chronic|serious) illness|\bdementia|\balzheimer/,
	'Eating disorder': /\beating disorder|\banorexi|\bbulimi/,
	'Drugs or alcohol': /\bdrugs?\b|\balcohol|\baddict(?!.*\bstigma)|\boverdos|\bdrunk/,
	Racism: /\bracis|\bn-?word|\bracial|\bhate speech|\bblackface|\banti-?semit/,
	'Homophobia or transphobia': /\bhomophob|\btransphob|\bbiphob|\bconversion therapy|\bmisgender|\bdeadnam|\b(?:gay|lgbt\S*|trans|queer)\b.*\b(?:slur|hate|outed|attack)/,
	Gore: /\bgor[ey]|\bblood|\bmutilat|\bdecapitat|\bdismember|\bamputat/,
	Torture: /\btortur/,
	'Jump scares': /\bjump[- ]?scare/,
	'Flashing lights': /\bflashing|\bstrob|\bepilep/,
	Needles: /\bneedle|\bsyringe/,
	'Spiders or insects': /\bspider|\b(?:bed)?bugs?\b|\binsect|\bcockroach/,
	Vomiting: /\bvomit|\bpuk(?:e|ing)|\bthrows? up/,
};
const escaped = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Words of the user are looked for as they are, with or without an s
function compare(subject: string, topic: string): boolean {
	const name = normalize(topic);
	const known = PATTERNS[subject];
	if (known) return known.test(name);
	const word = normalize(subject).replace(/s$/, '');
	return word.length > 2 && new RegExp(`(?<!\\p{L})${escaped(word)}s?(?!\\p{L})`, 'u').test(name);
}

// The same few hundred pairs for every title
const ABOUT = new Map<string, boolean>();
export function isAbout(subject: string, topic: string): boolean {
	const pair = `${subject}\n${topic}`;
	const known = ABOUT.get(pair);
	if (known !== undefined) return known;
	if (ABOUT.size > 50_000) ABOUT.clear();
	const isIt = compare(subject, topic);
	ABOUT.set(pair, isIt);
	return isIt;
}

// One vote is not an answer. Three that say yes are, a "no" needs five.
export function verdictOf({ yes, no }: Pick<Vote, 'yes' | 'no'>): Verdict {
	const total = yes + no;
	if (yes >= 3 && yes / total >= 0.6) return 'yes';
	return total < 5 ? 'few' : yes / total <= 0.2 ? 'no' : 'mixed';
}

const chosenSubjects = (subjects: readonly string[], topics: readonly Topic[]) => subjects.length > 0 ? subjects : topics.length > 0 ? [] : WARNING_SUBJECTS;

// Subjects first, then the ones chosen on their site. The worst news of a subject is the one that counts.
export function votesBySubject(votes: readonly Vote[], subjects: readonly string[], topics: readonly Topic[] = []): SubjectVotes[] {
	const ofSubject = (subject: string, about: Vote[]): SubjectVotes => {
		const told = about.map(vote => ({ vote, verdict: verdictOf(vote) }));
		const verdict = told.some(vote => vote.verdict === 'yes') ? 'yes' : told.some(vote => vote.verdict === 'mixed') ? 'mixed'
			: told.length === 0 || told.some(({ vote, verdict: said }) => said === 'few' && vote.yes > 0) || !told.some(vote => vote.verdict === 'no') ? 'few' : 'no';
		return { subject, verdict, votes: told.filter(vote => vote.verdict === verdict).map(({ vote }) => vote).sort((a, b) => b.yes - a.yes || a.no - b.no || a.name.localeCompare(b.name)) };
	};
	const all = [...chosenSubjects(subjects, topics).map(subject => ofSubject(subject, votes.filter(({ name }) => isAbout(subject, name)))), ...topics.map(({ id, name }) => ofSubject(name, votes.filter(vote => vote.id === id)))];
	return VERDICTS.flatMap(verdict => all.filter(subject => subject.verdict === verdict));
}

// What a note keeps: the subjects, not the votes. A list for each answer, so that a Base finds them as they are.
export interface NotedVotes { id: number; checkedOn: number; told: ReadonlyMap<string, Verdict> }
const LISTS = [['yes', 'reported_warnings'], ['mixed', 'disputed_warnings'], ['no', 'unlikely_warnings']] as const satisfies readonly (readonly [Verdict, string])[];
export const VOTES_PROPERTIES = [...LISTS.map(([, name]) => name), 'warnings_page', 'warnings_checked'] as const;
export function writeVotes(id: number, checkedOn: number, subjects: readonly SubjectVotes[]): Frontmatter {
	const lists = LISTS.map(([verdict, name]) => {
		const names = joinWarnings(subjects.filter(subject => subject.verdict === verdict).map(({ subject }) => subject));
		return [name, names.length > 0 ? names : undefined];
	});
	return { ...Object.fromEntries(lists) as Frontmatter, warnings_page: `https://www.doesthedogdie.com/media/${id}`, warnings_checked: toLocalDate(new Date(checkedOn)) };
}

// null: never read, or the page or the date is gone
export function readNotedVotes(properties: Frontmatter): NotedVotes | null {
	const id = itemNumber(toText(properties['warnings_page']));
	const date = parseDate(properties['warnings_checked']);
	if (!id || !date) return null;
	// Written twice by hand, the worst news counts
	const told = new Map([...LISTS].reverse().flatMap(([verdict, name]) => readWarnings(properties[name]).map((subject): [string, Verdict] => [normalize(subject), verdict])));
	return { id, checkedOn: Date.parse(`${date}T00:00`), told };
}

// The same subjects as with the votes. One that the note does not have is not known.
export function toldBySubject({ told }: Pick<NotedVotes, 'told'>, subjects: readonly string[], topics: readonly Topic[] = []): SubjectVotes[] {
	const all = [...chosenSubjects(subjects, topics), ...topics.map(({ name }) => name)].map((subject): SubjectVotes => ({ subject, verdict: told.get(normalize(warningName(subject))) ?? 'few', votes: [] }));
	return VERDICTS.flatMap(verdict => all.filter(subject => subject.verdict === verdict));
}

const MONTH = 30 * 86_400_000;
// Votes of an older title hardly move. A recent one still gets them, and other subjects need other lines.
export function isNoteOld({ checkedOn }: Pick<NotedVotes, 'checkedOn'>, year: number | null, subjectsOn: string, now: number): boolean {
	const isRecent = year === null || year >= new Date(now).getFullYear() - 1;
	return toLocalDate(new Date(checkedOn)) <= subjectsOn || (isRecent && now - checkedOn > MONTH);
}

const same = (a: string, b: string) => normalize(a).replace(/[^\p{L}\p{N}]+/gu, '') === normalize(b).replace(/[^\p{L}\p{N}]+/gu, '');
// By name, only when nothing else can be meant
export const isNamed = (item: Item, { type, year, titles }: { type: MediaType; year: number | null; titles: readonly string[] }) =>
	item.type === type && year !== null && item.year === year && titles.some(title => title !== '' && same(title, item.name));

// "https://www.doesthedogdie.com/media/10752" or its number
export function itemNumber(value: string): number | null {
	const match = /^\s*(\d{1,9})\s*$/.exec(value) ?? /doesthedogdie\.com\/(?:media|items?)\/(\d{1,9})\b/i.exec(value);
	return Number(match?.[1]) || null;
}
