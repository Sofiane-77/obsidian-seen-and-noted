import { toList, type Frontmatter } from './media';
import { inOrder } from './order';

// The plugin always works with the names of "Movie and TV show tracker". This is where they
// become the ones chosen by the user, and back.

interface Property {
	name: string;
	french: string;
	// Without it a feature stops working: it can be renamed, not removed
	isRequired?: boolean;
	list?: 'names' | 'people';
}

export const PROPERTIES: Property[] = [
	{ name: 'Title', french: 'Titre', isRequired: true },
	{ name: 'original_title', french: 'Titre original' },
	{ name: 'latin_title', french: 'Titre en lettres latines' },
	{ name: 'Type', french: 'Type', isRequired: true },
	{ name: 'Status', french: 'Statut', isRequired: true },
	{ name: 'Rating', french: 'Note', isRequired: true },
	{ name: 'rating_details', french: 'Note par critère', isRequired: true },
	{ name: 'favorite', french: 'Favori', isRequired: true },
	{ name: 'rewatch', french: 'À revoir', isRequired: true },
	{ name: 'watched', french: 'Vu le', isRequired: true },
	{ name: 'seen_without_date', french: 'Vu sans date (fois)', isRequired: true },
	{ name: 'watch_notes', french: 'Avis par visionnage', isRequired: true },
	{ name: 'started', french: 'Commencé le', isRequired: true },
	{ name: 'stopped_at', french: 'Arrêté à (minutes)', isRequired: true },
	{ name: 'planned', french: 'Prévu le', isRequired: true },
	{ name: 'planned_at', french: 'Prévu où', isRequired: true },
	{ name: 'quotes', french: 'Citations', isRequired: true },
	{ name: 'moods', french: 'Humeurs', isRequired: true },
	{ name: 'content_warnings', french: 'Avertissements', isRequired: true },
	{ name: 'reported_warnings', french: 'Avertissements signalés', isRequired: true },
	{ name: 'disputed_warnings', french: 'Avertissements discutés', isRequired: true },
	{ name: 'unlikely_warnings', french: 'Avertissements peu probables', isRequired: true },
	{ name: 'warnings_page', french: 'Page des avertissements', isRequired: true },
	{ name: 'warnings_checked', french: 'Avertissements vérifiés le', isRequired: true },
	{ name: 'added', french: 'Ajouté le' },
	{ name: 'TMDB ID', french: 'Numéro TMDB', isRequired: true },
	{ name: 'imdb_id', french: 'Numéro IMDb' },
	{ name: 'found_on', french: 'Trouvé sur', isRequired: true },
	{ name: 'Poster', french: 'Affiche', isRequired: true },
	{ name: 'banner', french: 'Bannière', isRequired: true },
	{ name: 'banner_position', french: 'Cadrage de la bannière', isRequired: true },
	{ name: 'tmdb_banner', french: 'Bannière TMDB' },
	{ name: 'Genre', french: 'Genres', list: 'names' },
	{ name: 'Director', french: 'Réalisateur', list: 'people' },
	{ name: 'Writer', french: 'Scénariste', list: 'people' },
	{ name: 'Cast', french: 'Acteurs', list: 'people' },
	{ name: 'cast_roles', french: 'Rôles' },
	{ name: 'overview', french: 'Résumé' },
	{ name: 'tagline', french: 'Accroche' },
	{ name: 'awards', french: 'Récompenses' },
	{ name: 'based_on', french: 'D’après' },
	{ name: 'release_date', french: 'Date de sortie' },
	{ name: 'Duration', french: 'Durée' },
	{ name: 'age_rating', french: 'Âge conseillé' },
	{ name: 'Avg vote', french: 'Note TMDB' },
	{ name: 'imdb_rating', french: 'Note IMDb' },
	{ name: 'rotten_tomatoes', french: 'Rotten Tomatoes (%)' },
	{ name: 'metacritic', french: 'Metacritic' },
	{ name: 'Popularity', french: 'Popularité' },
	{ name: 'original_language', french: 'Langue originale' },
	{ name: 'origin_country', french: 'Pays d’origine', list: 'names' },
	{ name: 'trailer', french: 'Bande-annonce' },
	{ name: 'belongs_to_collection', french: 'Saga' },
	{ name: 'saga_number', french: 'Numéro dans la saga' },
	{ name: 'production_company', french: 'Studios', list: 'names' },
	{ name: 'network', french: 'Chaîne d’origine', list: 'names' },
	{ name: 'Available On', french: 'Disponible sur', list: 'names' },
	{ name: 'budget', french: 'Budget' },
	{ name: 'revenue', french: 'Recettes' },
	{ name: 'First Air Date', french: 'Première diffusion' },
	{ name: 'total_seasons', french: 'Saisons' },
	{ name: 'total_episodes', french: 'Épisodes' },
	{ name: 'season_episodes', french: 'Épisodes par saison' },
	{ name: 'episodes_seen', french: 'Épisodes vus', isRequired: true },
	{ name: 'seen_episodes', french: 'Détail des épisodes vus', isRequired: true },
	{ name: 'skipped_episodes', french: 'Épisodes passés', isRequired: true },
	{ name: 'episode_notes', french: 'Avis par épisode', isRequired: true },
	{ name: 'episode_dates', french: 'Dates des épisodes', isRequired: true },
	{ name: 'earlier_runs', french: 'Visionnages précédents', isRequired: true },
	{ name: 'episode_runtime', french: 'Durée d’un épisode' },
	{ name: 'last_episode_date', french: 'Dernier épisode' },
	{ name: 'in_production', french: 'En production' },
];
// How a new note is written when the user did not choose. The two of Obsidian can be moved, not renamed.
export const USUAL_ORDER = [
	'Title', 'aliases', 'Rating', 'rating_details', 'Status', 'watched', 'Type', 'TMDB ID', 'tags', 'original_title', 'latin_title', 'Poster', 'banner', 'banner_position', 'tmdb_banner', 'Genre', 'Duration', 'First Air Date', 'Avg vote', 'imdb_rating', 'rotten_tomatoes', 'metacritic', 'Popularity',
	'Cast', 'cast_roles', 'Director', 'Writer', 'original_language', 'origin_country', 'overview', 'tagline', 'awards', 'based_on', 'trailer', 'budget', 'revenue', 'imdb_id', 'found_on', 'age_rating', 'belongs_to_collection', 'saga_number', 'production_company',
	'network', 'Available On', 'release_date', 'total_episodes', 'total_seasons', 'season_episodes', 'episode_runtime', 'last_episode_date', 'in_production', 'episodes_seen', 'seen_episodes', 'skipped_episodes',
	'episode_dates', 'episode_notes', 'earlier_runs', 'watch_notes', 'seen_without_date', 'started', 'stopped_at', 'planned', 'planned_at', 'quotes', 'moods', 'content_warnings', 'reported_warnings', 'disputed_warnings', 'unlikely_warnings', 'warnings_page', 'warnings_checked', 'favorite', 'rewatch', 'added',
];
const BY_NAME = new Map(PROPERTIES.map(property => [property.name, property]));
// Obsidian gives these a meaning
const RESERVED = ['tags', 'aliases', 'cssclasses', 'position'];

export const LIST_FORMATS = ['text', 'list', 'links'] as const;
export type ListFormat = typeof LIST_FORMATS[number];

export interface PropertyOptions {
	// Empty: the usual order
	propertyOrder: string[];
	propertyNames: Record<string, string>;
	// Names chosen before, still used by some notes
	formerNames: Record<string, string[]>;
	hiddenProperties: string[];
	listFormat: ListFormat;
}

export function formatList(name: string, value: unknown, format: ListFormat): unknown {
	const items = toList(value);
	if (format === 'text') return items.join(', ');
	return format === 'links' && BY_NAME.get(name)?.list === 'people' ? items.map(item => `[[${item}]]`) : items;
}

const isLink = (item: unknown) => typeof item === 'string' && item.startsWith('[[');

export function renameKeys(frontmatter: Frontmatter, names: [string, string][]): void {
	const renamed = new Map(names);
	const entries = Object.entries(frontmatter);
	// Written again one by one: the order of the properties stays the same
	for (const [name] of entries) delete frontmatter[name];
	for (const [name, value] of entries) frontmatter[renamed.get(name) ?? name] = value;
}

// Written again one by one, the ones that are not in the list at the end
export function sortKeys(frontmatter: Frontmatter, keys: readonly string[]): void {
	const entries = Object.entries(frontmatter);
	const place = (name: string) => { const i = keys.indexOf(name); return i < 0 ? keys.length : i; };
	for (const [name] of entries) delete frontmatter[name];
	for (const [name, value] of entries.sort(([a], [b]) => place(a) - place(b))) frontmatter[name] = value;
}

// The visible ones in their new order. The hidden ones keep their place.
export function withMoved(order: readonly string[], shown: readonly string[]): string[] {
	const left = [...shown];
	return order.map(name => shown.includes(name) ? left.shift() ?? name : name);
}

export class PropertyMap {
	constructor(private readonly options: PropertyOptions) {}

	// The name for new notes
	name(name: string): string {
		return this.options.propertyNames[name] || name;
	}

	isHidden(name: string): boolean {
		return this.options.hiddenProperties.includes(name) && !BY_NAME.get(name)?.isRequired;
	}

	// The name in this note: the chosen one, else the one it was written with
	private keyIn(raw: Frontmatter, name: string): string | null {
		return [this.name(name), name, ...(this.options.formerNames[name] ?? [])].find(key => key in raw) ?? null;
	}

	// One property, without reading the others
	value(raw: Frontmatter, name: string): unknown {
		const key = this.keyIn(raw, name);
		return key === null ? undefined : raw[key];
	}

	read(raw: Frontmatter): Frontmatter {
		const result = { ...raw };
		for (const { name } of PROPERTIES) {
			const key = this.keyIn(raw, name);
			if (key !== null) result[name] = raw[key];
		}
		return result;
	}

	// Only the names of the plugin, without the ones they have in the note
	readOnly(raw: Frontmatter): Frontmatter {
		const result = this.read(raw);
		for (const { name } of PROPERTIES) {
			const key = this.keyIn(raw, name);
			if (key !== null && key !== name) delete result[key];
		}
		return result;
	}

	// A note keeps its own names and its own way to write lists
	write(raw: Frontmatter, changes: Frontmatter): Frontmatter {
		const result: Frontmatter = {};
		for (const [name, value] of Object.entries(changes)) {
			const key = this.keyIn(raw, name);
			if (key === null && this.isHidden(name)) continue;
			result[key ?? this.name(name)] = BY_NAME.get(name)?.list ? formatList(name, value, this.formatOf(key === null ? undefined : raw[key])) : value;
		}
		return result;
	}

	private formatOf(value: unknown): ListFormat {
		if (Array.isArray(value) && value.length > 0) return value.some(isLink) ? 'links' : 'list';
		return typeof value === 'string' && value.trim() ? 'text' : this.options.listFormat;
	}

	// The properties of a note, in the order of the user. null: they are already, or no order was chosen.
	order(raw: Frontmatter): string[] | null {
		if (this.options.propertyOrder.length === 0) return null;
		const known = inOrder(USUAL_ORDER, this.options.propertyOrder).flatMap(name => (BY_NAME.has(name) ? this.keyIn(raw, name) : name in raw ? name : null) ?? []);
		const keys = [...known, ...Object.keys(raw).filter(name => !known.includes(name))];
		return Object.keys(raw).every((name, i) => name === keys[i]) ? null : keys;
	}

	// Gives an existing note the chosen names and lists
	convert(raw: Frontmatter): { names: [string, string][]; lists: Frontmatter } {
		const names: [string, string][] = [];
		const lists: Frontmatter = {};
		for (const { name, list } of PROPERTIES) {
			const key = this.keyIn(raw, name);
			if (key === null) continue;
			if (key !== this.name(name)) names.push([key, this.name(name)]);
			if (!list || toList(raw[key]).length === 0) continue;
			const value = formatList(name, raw[key], this.options.listFormat);
			if (JSON.stringify(value) !== JSON.stringify(raw[key])) lists[this.name(name)] = value;
		}
		return { names, lists };
	}
}

export type NameProblem = 'invalid' | 'taken';

export function checkName(name: string, value: string, options: PropertyOptions): NameProblem | null {
	if (!value || value === name) return null;
	if (/[\n\r[\]{}#^|"\\]/.test(value) || value.length > 60) return 'invalid';
	const same = (other: string | undefined) => other?.toLowerCase() === value.toLowerCase();
	const isTaken = RESERVED.some(same) || PROPERTIES.some(property => property.name !== name &&
		(same(property.name) || same(options.propertyNames[property.name]) || (options.formerNames[property.name] ?? []).some(same)));
	return isTaken ? 'taken' : null;
}
