import { previewImport, type Preview } from '../domain/importPreview';
import { conflictsOf, joinValues, putBlock, usualAnswer, type Answer, type Conflict } from '../domain/kept';
import { formatDate, formatRating, statusLabel, t } from '../i18n';
import { keptIn, nameOf, type Match, type MatchResult } from '../importer';
import type SeenAndNotedPlugin from '../main';
import { runPool } from '../pool';

const PAGE = 100;
interface Line { key: string; match: Match; name: string; preview: Preview; conflicts: Conflict[] }

function describe({ status, rating, dates, starts, episodes, episodeDates, hasMoreEpisodes, hasDetails, hasText, planned, isFavorite, isRewatch, lists, hasKept }: Preview, isUnsettled: boolean): string {
	return [
		status ? statusLabel(status) : '',
		rating === null ? '' : formatRating(rating),
		dates > 0 ? t('previewDates', { count: dates }) : '',
		starts > 0 ? t('previewStarts', { count: starts }) : '',
		episodes > 0 ? t('previewEpisodes', { count: episodes }) : hasMoreEpisodes ? t('previewMoreEpisodes') : '',
		episodeDates > 0 && episodes === 0 ? t('previewEpisodeDates', { count: episodeDates }) : '',
		hasDetails ? t('previewDetails') : '',
		planned ? t('plannedFor', { date: formatDate(planned) }) : '',
		isFavorite ? t('favorite') : '',
		isRewatch ? t('toRewatch') : '',
		lists.length > 0 ? t('previewLists', { count: lists.length, names: lists.join(', ') }) : '',
		hasText ? t('previewText') : '',
		isUnsettled ? t('previewToChoose') : hasKept ? t('previewKept') : '',
	].filter(Boolean).join(' · ');
}

// Everything the import would write, to tick or not. "refused" keeps what was unticked.
// The notes where a comment would go, by path. Only read when something goes in their text.
export async function readNotes(plugin: SeenAndNotedPlugin, { matches }: MatchResult): Promise<Map<string, string>> {
	const texts = new Map<string, string>();
	await runPool(Array.from(matches.values()).filter(({ title }) => title.comment || title.text || title.extras.length > 0), 8, async ({ type, id }) => {
		const known = plugin.library.find(type, id);
		const file = known && plugin.library.file(known);
		if (file) texts.set(file.path, await plugin.app.vault.cachedRead(file));
	});
	return texts;
}

// The lists of the import that do not exist yet
export async function findNewLists(plugin: SeenAndNotedPlugin, { matches }: MatchResult): Promise<Set<string>> {
	const names = new Set(Array.from(matches.values()).flatMap(({ title }) => title.lists.map(({ name }) => name)));
	for (const name of names) if (await plugin.lists.find(name)) names.delete(name);
	return names;
}

// What the notes and the library already have
export interface Known { texts: Map<string, string>; newLists: Set<string> }
// What the user says in the window: titles unticked, and which version to keep
export interface Choices { refused: Set<string>; answers: Map<string, Map<string, Answer>> }

const conflictsIn = (plugin: SeenAndNotedPlugin, { title }: Match, writesComments: boolean, text = '') => {
	const kept = keptIn(plugin, title, writesComments, text);
	return kept ? conflictsOf(text, kept) : [];
};

export function hasConflicts(plugin: SeenAndNotedPlugin, { matches }: MatchResult, writesComments: boolean, texts: Known['texts']): boolean {
	return Array.from(matches.values()).some(match => {
		const known = plugin.library.find(match.type, match.id);
		return known !== undefined && conflictsIn(plugin, match, writesComments, texts.get(known.path)).length > 0;
	});
}

// Returns what follows the ticks: a title left out has nothing to settle
function renderConflicts(parent: HTMLElement, lines: Line[], { refused, answers }: Choices): () => void {
	const count = lines.reduce((sum, { conflicts }) => sum + conflicts.length, 0);
	if (count === 0) return () => {};
	const section = parent.createDiv({ cls: 'seen-and-noted-conflicts' });
	section.createDiv({ cls: 'seen-and-noted-review-head', text: t('conflicts', { count }) });
	section.createEl('p', { cls: 'seen-and-noted-muted', text: t('conflictsHelp') });
	const groups = lines.flatMap(({ key, match: { title }, name, conflicts }) => conflicts.map(conflict => {
		const chosen = answers.get(key) ?? new Map<string, Answer>();
		answers.set(key, chosen);
		if (!chosen.has(conflict.key)) chosen.set(conflict.key, usualAnswer(conflict));
		const group = section.createEl('fieldset', { cls: 'seen-and-noted-conflict' });
		group.createEl('legend', { text: `${title.year ? `${name} (${title.year})` : name} · ${conflict.name || t('conflictText')}` });
		const add = (answer: Answer, label: string, text = '') => {
			const row = group.createEl('label');
			const radio = row.createEl('input', { type: 'radio', attr: { name: `seen-and-noted-${key}-${conflict.key}`, value: answer } });
			radio.checked = chosen.get(conflict.key) === answer;
			radio.addEventListener('change', () => { chosen.set(conflict.key, answer); });
			const words = row.createDiv();
			words.createDiv({ cls: 'seen-and-noted-muted', text: label });
			if (text) words.createDiv({ cls: 'seen-and-noted-conflict-text', text });
		};
		add('mine', t(conflict.mine ? 'conflictMine' : 'conflictRemoved'), conflict.mine);
		add('theirs', t('conflictTheirs', { name: title.from }), conflict.theirs);
		if (conflict.mine) add('both', t('conflictBoth'), conflict.name ? joinValues(conflict.mine, conflict.theirs) : '');
		return { key, group };
	}));
	return () => groups.forEach(({ key, group }) => { group.disabled = refused.has(key); });
}

export function renderReview(parent: HTMLElement, plugin: SeenAndNotedPlugin, { matches }: MatchResult, writesComments: boolean, { texts, newLists }: Known, choices: Choices, onChange: (count: number) => void): void {
	const lines = Array.from(matches, ([key, match]): Line => {
		const known = plugin.library.find(match.type, match.id);
		const text = known && texts.get(known.path);
		const conflicts = known ? conflictsIn(plugin, match, writesComments, text) : [];
		const kept = keptIn(plugin, match.title, writesComments, text);
		const hasKept = conflicts.length > 0 || (kept !== null && putBlock(text ?? '', kept, '') !== null);
		return { key, match, conflicts, name: known?.title ?? nameOf(match.title), preview: previewImport(known ? plugin.library.frontmatter(known) : null, match.type, match.title, writesComments, text, newLists, hasKept) };
	}).sort((a, b) => a.name.localeCompare(b.name));
	const useful = lines.filter(({ preview }) => preview.kind !== 'same');
	const { refused } = choices;
	const refreshConflicts = renderConflicts(parent, useful, choices);
	const update = () => {
		refreshConflicts();
		onChange(useful.filter(({ key }) => !refused.has(key)).length);
	};

	for (const kind of ['new', 'changed'] as const) {
		const group = useful.filter(({ preview }) => preview.kind === kind);
		if (group.length === 0) continue;
		const section = parent.createDiv({ cls: 'seen-and-noted-review' });
		const head = section.createEl('label', { cls: 'seen-and-noted-review-head' });
		const all = head.createEl('input', { type: 'checkbox' });
		head.createSpan({ text: t(kind === 'new' ? 'reviewNew' : 'reviewChanged', { count: group.length }) });
		const list = section.createDiv({ cls: 'seen-and-noted-review-list' });
		const boxes = new Map<string, HTMLInputElement>();
		const refresh = () => {
			const count = group.filter(({ key }) => !refused.has(key)).length;
			all.checked = count === group.length;
			all.indeterminate = count > 0 && count < group.length;
			update();
		};
		const choose = (key: string, isChosen: boolean) => {
			if (isChosen) refused.delete(key);
			else refused.add(key);
		};
		all.addEventListener('change', () => {
			const { checked } = all;
			for (const { key } of group) choose(key, checked);
			boxes.forEach(box => box.checked = checked);
			refresh();
		});
		let shown = 0;
		const more = createEl('button', { attr: { type: 'button' } });
		const showMore = () => {
			for (const { key, match: { title }, name, preview, conflicts } of group.slice(shown, shown + PAGE)) {
				const row = list.createEl('label', { cls: 'seen-and-noted-review-row' });
				const box = row.createEl('input', { type: 'checkbox' });
				box.checked = !refused.has(key);
				box.addEventListener('change', () => { choose(key, box.checked); refresh(); });
				boxes.set(key, box);
				row.createSpan({ text: title.year ? `${name} (${title.year})` : name });
				row.createSpan({ cls: 'seen-and-noted-muted', text: describe(preview, conflicts.length > 0) });
			}
			shown += PAGE;
			more.remove();
			if (shown >= group.length) return;
			more.setText(t('reviewMore', { count: group.length - shown }));
			list.append(more);
		};
		more.addEventListener('click', showMore);
		showMore();
		refresh();
	}
	const same = lines.length - useful.length;
	if (same > 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('reviewSame', { count: same }) });
	update();
}
