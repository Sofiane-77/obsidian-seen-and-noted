import { type MediaType } from './media';
import { toList, toText, type Frontmatter } from './frontmatter';
import { sanitizeFileName } from './filename';
import { type ListFormat } from './propertyMap';
import { formatNames } from './noteProperties';
import { normalize } from './search';
import { inScale } from './rating';

export const DEFAULT_FILE_NAME = '{{title}} (TMDB-{{id}})';
export const DEFAULT_TAGS = 'tvtracker, {{type}}';

const FRENCH: Record<string, string> = {
	titre: 'title', titre_original: 'original_title', titre_latin: 'latin_title', annee: 'year', note: 'rating', statut: 'status', vu: 'watched', aujourdhui: 'today', acteurs: 'cast',
	realisateur: 'director', scenariste: 'writer', resume: 'overview', affiche: 'poster', bande_annonce: 'trailer', duree: 'runtime', sortie: 'release_date', studios: 'studio',
	plateformes: 'platforms', langue: 'language', pays: 'country', moyenne: 'average', saisons: 'seasons', episodes: 'episodes', lien: 'tmdb_url', numero_saga: 'saga_number', chaine: 'network',
};

export interface TemplateChoice { templatePath: string; hasShowTemplate: boolean; showTemplatePath: string }

export const templateFor = ({ templatePath, hasShowTemplate, showTemplatePath }: TemplateChoice, type: MediaType): string => type === 'Series' && hasShowTemplate ? showTemplatePath : templatePath;

// A template is never a title, even one put aside for now
export const isTemplate = ({ templatePath, showTemplatePath }: TemplateChoice, path: string): boolean => path !== '' && (path === templatePath || path === showTemplatePath);

export type Variables = Record<string, unknown>;

// TMDB can be edited by anyone: its texts must not run as code of Templater or Dataview
const isolate = (text: string) => text.replace(/<%/g, '< %').replace(/`/g, '\'');

export function safeProperties(properties: Frontmatter): Frontmatter {
	return Object.fromEntries(Object.entries(properties).map(([name, value]) => [name, typeof value === 'string' ? isolate(value) : value]));
}

export function noteVariables(properties: Frontmatter, type: MediaType, id: number | null, today: string, format: ListFormat): Variables {
	const date = toText(properties['release_date']) || toText(properties['First Air Date']);
	const list = (name: string) => {
		const value = formatNames(name, toText(properties[name]) || properties[name], format === 'links' ? 'links' : 'list') as string[];
		return value.map(isolate);
	};
	const text = (name: string) => isolate(toText(properties[name])).replace(/\s+/g, ' ');
	const number = (name: string) => typeof properties[name] === 'number' && properties[name] !== 0 ? properties[name] : null;
	const rating = number('Rating');
	return {
		title: text('Title'),
		original_title: text('original_title'),
		latin_title: text('latin_title'),
		year: date ? Number(date.slice(0, 4)) : null,
		type,
		id: id === null ? '' : `${type === 'Movie' ? 'M' : 'TV'}${id}`,
		rating: rating === null ? null : inScale(rating),
		status: text('Status'),
		watched: toList(properties['watched'])[0] ?? '',
		today,
		genres: list('Genre'),
		cast: list('Cast'),
		director: list('Director'),
		writer: list('Writer'),
		studio: list('production_company'),
		platforms: list('Available On'),
		overview: text('overview'),
		poster: text('Poster'),
		trailer: text('trailer'),
		runtime: parseInt(toText(properties['Duration']) || toText(properties['episode_runtime']), 10) || null,
		release_date: date,
		saga: text('belongs_to_collection'),
		saga_number: number('saga_number'),
		network: list('network'),
		language: text('original_language'),
		country: list('origin_country'),
		average: number('Avg vote'),
		age: typeof properties['age_rating'] === 'number' ? properties['age_rating'] : null,
		seasons: number('total_seasons'),
		episodes: number('total_episodes'),
		tmdb_url: `https://www.themoviedb.org/${type === 'Movie' ? 'movie' : 'tv'}/${id}`,
		imdb_url: text('imdb_id') ? `https://www.imdb.com/title/${text('imdb_id')}/` : '',
	};
}

export const VARIABLES = Object.keys(noteVariables({}, 'Movie', 1, '', 'text'));

function find(variables: Variables, name: string): { value: unknown } | null {
	const key = normalize(name).trim().replace(/[\s-]+/g, '_');
	const known = key in variables ? key : FRENCH[key];
	return known ? { value: variables[known] } : null;
}

const VARIABLE = /{{\s*([^{}\n]+?)\s*}}/g;

// Unknown variables stay as they are: they can belong to another plugin
export function fillText(text: string, variables: Variables): string {
	return text.replace(VARIABLE, (whole, name: string) => {
		const found = find(variables, name);
		if (!found) return whole;
		return Array.isArray(found.value) ? found.value.join(', ') : toText(found.value);
	});
}

export function splitTemplate(content: string): { properties: string; body: string } {
	const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/m.exec(content);
	return match?.index === 0 ? { properties: match[1] ?? '', body: content.slice(match[0].length) } : { properties: '', body: content };
}

// "year: {{year}}" is not valid YAML: the variables are quoted when they are alone
export function quoteVariables(yaml: string): string {
	return yaml.replace(/^(\s*(?:-\s+|[^\s:#][^:\n]*:\s+)+)({{[^{}\n]*}}.*?)\s*$/gm, (_, start: string, value: string) => `${start}${JSON.stringify(value)}`);
}

// A variable alone keeps its type: a number, a list…
export function fillValue(value: unknown, variables: Variables): unknown {
	if (Array.isArray(value)) return value.flatMap(item => fillValue(item, variables));
	if (typeof value !== 'string') return value;
	const alone = /^{{\s*([^{}\n]+?)\s*}}$/.exec(value.trim());
	const found = alone?.[1] ? find(variables, alone[1]) : null;
	return found ? found.value : fillText(value, variables);
}

// The values of the title win over the ones of the template. Tags and aliases add up.
export function mergeTemplate(properties: Frontmatter, extra: Frontmatter, variables: Variables): Frontmatter {
	const result = { ...properties };
	for (const [name, value] of Object.entries(extra)) {
		const filled = fillValue(value, variables);
		if (name === 'tags' || name === 'aliases') result[name] = Array.from(new Set([...toList(properties[name]), ...toList(filled)]));
		else if (!(name in result)) result[name] = filled;
	}
	return result;
}

export function fillTags(pattern: string, variables: Variables): string[] {
	return toList(pattern).map(tag => fillText(tag, variables).trim().replace(/^#/, '').replace(/[\s,]+/g, '-')).filter(Boolean);
}

export function fillFileName(pattern: string, variables: Variables): string {
	const fill = (text: string) => sanitizeFileName(fillText(text, { ...variables, title: sanitizeFileName(toText(variables['title'])) }), 200);
	// Without a year, "Heat ()" would be odd
	const name = fill(pattern.trim() || DEFAULT_FILE_NAME).replace(/\s*(?:\(\s*\)|-\s*$)/g, '').trim();
	return name && name !== 'Untitled' ? name : fill(DEFAULT_FILE_NAME);
}
