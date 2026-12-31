import { fieldKey, startsDown, type OwnField } from './fields';
import { SORTS, type Sort } from './sort';
import { normalize, searchName } from './search';

export const WIDGETS = ['posters', 'list', 'card', 'episodes', 'grid', 'upcoming', 'goal', 'memories', 'quote', 'stats'] as const;
export const FIGURES = ['films', 'shows', 'viewings', 'time', 'average', 'left'] as const;
export type Figure = typeof FIGURES[number];
export type WidgetKind = typeof WIDGETS[number];

export interface WidgetOptions {
	show: WidgetKind | null;
	search: string;
	title: string;
	// Name of a list of the user
	list: string;
	// Without a sort, a list keeps its order
	isSorted: boolean;
	sort: Sort;
	descending: boolean;
	limit: number;
	// Of the numbers. Empty: all of them
	figures: Figure[];
	// Null: every year
	year: number | null;
	// Lines that mean nothing, to tell the user
	unknown: string[];
}

const KEYS: Record<string, 'show' | 'search' | 'title' | 'list' | 'sort' | 'limit' | 'figures' | 'year'> = {
	figures: 'figures', chiffres: 'figures', year: 'year', annee: 'year',
	list: 'list', liste: 'list',
	show: 'show', afficher: 'show', search: 'search', recherche: 'search', title: 'title', titre: 'title', sort: 'sort', tri: 'sort', limit: 'limit', limite: 'limit',
};
const SHOW: Record<string, WidgetKind> = {
	posters: 'posters', affiches: 'posters', list: 'list', liste: 'list', card: 'card', fiche: 'card', episodes: 'episodes', grid: 'grid', grille: 'grid', upcoming: 'upcoming', 'a venir': 'upcoming', goal: 'goal', objectif: 'goal',
	memories: 'memories', souvenirs: 'memories', quote: 'quote', citation: 'quote', stats: 'stats', chiffres: 'stats',
};
const FIGURE_NAMES: Record<string, Figure> = {
	...Object.fromEntries(FIGURES.map(figure => [figure, figure])), series: 'shows', visionnages: 'viewings', temps: 'time', moyenne: 'average', reste: 'left',
};
const SORT_NAMES: Record<string, Sort> = {
	...Object.fromEntries(SORTS.map(sort => [sort, sort])), vu: 'watched', titre: 'title', note: 'rating', sortie: 'release', duree: 'runtime', ajout: 'added',
};

// search: genre:drama rating:>=4
// sort: rating
// limit: 6
export function parseWidget(source: string, thisYear = new Date().getFullYear(), fields: readonly OwnField[] = []): WidgetOptions {
	const options: WidgetOptions = { show: null, search: '', title: '', list: '', isSorted: false, sort: 'watched', descending: true, limit: 12, figures: [], year: null, unknown: [] };
	for (const line of source.split('\n').map(line => line.trim()).filter(Boolean)) {
		const separator = line.indexOf(':');
		const key = KEYS[normalize(line.slice(0, Math.max(0, separator)).trim())];
		const value = line.slice(separator + 1).trim();
		if (key === 'search') options.search = value;
		else if (key === 'title') options.title = value.replace(/^\[\[|\]\]$/g, '').split('|')[0]?.trim() ?? '';
		else if (key === 'list') options.list = value.replace(/^\[\[|\]\]$/g, '').split('|')[0]?.trim() ?? '';
		else if (key === 'show' && SHOW[normalize(value)]) options.show = SHOW[normalize(value)] ?? null;
		else if (key === 'figures') {
			const names = value.split(/[,\s]+/).filter(Boolean);
			const known = names.flatMap(name => FIGURE_NAMES[normalize(name)] ?? []);
			options.figures = Array.from(new Set(known));
			if (known.length < names.length) options.unknown.push(line);
		} else if (key === 'year' && /^\d{4}$/.test(value)) options.year = Number(value);
		else if (key === 'year' && ['this', 'cette'].includes(normalize(value))) options.year = thisYear;
		else if (key === 'limit' && /^\d+$/.test(value) && Number(value) > 0) options.limit = Math.min(Number(value), 500);
		else if (key === 'sort') {
			const [name = '', direction = ''] = normalize(value).split(/\s+/);
			const sort = SORT_NAMES[name];
			if (sort && ['', 'asc', 'desc'].includes(direction)) {
				options.isSorted = true;
				options.sort = sort;
				options.descending = direction ? direction === 'desc' : sort !== 'title';
			} else {
				// One of the user, whose name can have spaces
				const [, own = '', way = ''] = /^(.*?)(?:\s+(asc|desc))?$/.exec(normalize(value)) ?? [];
				const field = fields.find(({ name, label, was = [] }) => [name, label, ...was].some(other => other && searchName(other) === searchName(own)));
				if (field) {
					options.isSorted = true;
					options.sort = fieldKey(field.name);
					options.descending = way ? way === 'desc' : startsDown(field);
				} else options.unknown.push(line);
			}
		} else options.unknown.push(line);
	}
	return options;
}
