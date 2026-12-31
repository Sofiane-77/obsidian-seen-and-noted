import { Setting, type DropdownComponent } from 'obsidian';
import { previewImport, type Preview } from '../domain/importPreview';
import { conflictsOf, joinValues, putBlock, usualAnswer, type Answer, type Conflict } from '../domain/kept';
import { formatDate, formatRating, statusLabel, t } from '../i18n';
import { ELSEWHERE_NAMES } from '../domain/elsewhere';
import { keptIn, nameOf, noteOf, type Match, type MatchResult } from '../services/importer';
import { piecesOf } from '../domain/textDiff';
import type SeenAndNotedPlugin from '../../../main';
import { runPool } from '../../../core/pool';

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
		isUnsettled ? t('previewChosen') : hasKept ? t('previewKept') : '',
	].filter(Boolean).join(' · ');
}

// Everything the import would write, to tick or not. "refused" keeps what was unticked.
// The notes where a comment would go, by path. Only read when something goes in their text.
export async function readNotes(plugin: SeenAndNotedPlugin, { matches }: MatchResult): Promise<Map<string, string>> {
	const texts = new Map<string, string>();
	await runPool(Array.from(matches.values()).filter(({ title }) => title.comment || title.text || title.extras.length > 0), 8, async match => {
		const known = noteOf(plugin, match);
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
// onReplace: another title of TMDB for a line of the file. focusOn: the one that was just changed.
export interface Replace { onReplace: (key: string, taken: NonNullable<Match['taken']>) => void; focusOn: string }
export interface Choices { refused: Set<string>; answers: Map<string, Map<string, Answer>> }

const conflictsIn = (plugin: SeenAndNotedPlugin, { title }: Match, writesComments: boolean, text = '') => {
	const kept = keptIn(plugin, title, writesComments, text);
	return kept ? conflictsOf(text, kept) : [];
};

export interface Question { key: string; heading: string; from: string; conflict: Conflict }

// What the user and the original both changed, title after title
export function findQuestions(plugin: SeenAndNotedPlugin, { matches }: MatchResult, writesComments: boolean, texts: Known['texts']): Question[] {
	return Array.from(matches).flatMap(([key, match]) => {
		const known = noteOf(plugin, match);
		const { from, year } = match.title;
		return known ? conflictsIn(plugin, match, writesComments, texts.get(known.path)).map(conflict => ({ key, from, conflict, heading: `${year ? `${known.title} (${year})` : known.title} · ${conflict.name || t('conflictText')}` })) : [];
	}).sort((a, b) => a.heading.localeCompare(b.heading));
}

const QUESTIONS = 50;
// From there, one answer for all is worth a menu
const MANY = 3;

export function renderQuestions(parent: HTMLElement, questions: Question[], answers: Choices['answers']): void {
	const answersOf = (key: string) => {
		const known = answers.get(key) ?? new Map<string, Answer>();
		answers.set(key, known);
		return known;
	};
	for (const { key, conflict } of questions) {
		const known = answersOf(key);
		if (!known.has(conflict.key)) known.set(conflict.key, usualAnswer(conflict));
	}
	const radios: { answer: Answer; question: Question; radio: HTMLInputElement }[] = [];
	const refresh = () => radios.forEach(({ answer, question: { key, conflict }, radio }) => { radio.checked = answersOf(key).get(conflict.key) === answer; });
	let all: DropdownComponent | null = null;
	if (questions.length >= MANY) {
		new Setting(parent).setName(t('conflictsAll')).addDropdown(dropdown => {
			all = dropdown.addOption('', t('conflictsOneByOne')).addOption('mine', t('conflictsMine')).addOption('theirs', t('conflictsTheirs')).addOption('both', t('conflictsBoth'));
			dropdown.onChange(value => {
				// One by one: back to what is proposed
				for (const { key, conflict } of questions) answersOf(key).set(conflict.key, value === '' || (value === 'both' && !conflict.mine) ? usualAnswer(conflict) : value as Answer);
				refresh();
			});
		});
	}
	const list = parent.createDiv({ cls: 'seen-and-noted-conflicts' });
	let shown = 0;
	const more = createEl('button', { attr: { type: 'button' } });
	const showMore = () => {
		for (const question of questions.slice(shown, shown + QUESTIONS)) {
			const { key, heading, from, conflict } = question;
			const group = list.createEl('fieldset', { cls: 'seen-and-noted-conflict' });
			group.createEl('legend', { text: heading });
			const add = (answer: Answer, label: string, text = '', other = '') => {
				const row = group.createEl('label');
				const radio = row.createEl('input', { type: 'radio', attr: { name: `seen-and-noted-${key}-${conflict.key}`, value: answer } });
				radio.addEventListener('change', () => {
					answersOf(key).set(conflict.key, answer);
					all?.setValue('');
				});
				radios.push({ answer, question, radio });
				const words = row.createDiv();
				words.createDiv({ cls: 'seen-and-noted-muted', text: label });
				if (!text) return;
				const place = words.createDiv({ cls: 'seen-and-noted-conflict-text' });
				piecesOf(text, other || text).forEach(({ text: piece, isOwn }) => isOwn ? place.createEl('strong', { text: piece }) : place.appendText(piece));
			};
			add('mine', t(conflict.mine ? 'conflictMine' : 'conflictRemoved'), conflict.mine, conflict.theirs);
			add('theirs', t('conflictTheirs', { name: from }), conflict.theirs, conflict.mine);
			if (conflict.mine) add('both', t('conflictBoth'), conflict.name ? joinValues(conflict.mine, conflict.theirs) : '');
		}
		refresh();
		shown += QUESTIONS;
		more.remove();
		if (shown >= questions.length) return;
		more.setText(t('reviewMore', { count: questions.length - shown }));
		list.append(more);
	};
	more.addEventListener('click', showMore);
	showMore();
}

export function renderReview(parent: HTMLElement, plugin: SeenAndNotedPlugin, { matches }: MatchResult, writesComments: boolean, { texts, newLists }: Known, { refused }: Choices, { onReplace, focusOn }: Replace, onChange: (count: number) => void): void {
	const lines = Array.from(matches, ([key, match]): Line => {
		const known = noteOf(plugin, match);
		const text = known && texts.get(known.path);
		const conflicts = known ? conflictsIn(plugin, match, writesComments, text) : [];
		const kept = keptIn(plugin, match.title, writesComments, text);
		const hasKept = conflicts.length > 0 || (kept !== null && putBlock(text ?? '', kept, '') !== null);
		return { key, match, conflicts, name: known?.title ?? nameOf(match.title), preview: previewImport(known ? plugin.library.frontmatter(known) : null, match.type, match.title, writesComments, text, newLists, hasKept) };
	}).sort((a, b) => a.name.localeCompare(b.name));
	const useful = lines.filter(({ preview }) => preview.kind !== 'same');
	const update = () => onChange(useful.filter(({ key }) => !refused.has(key)).length);

	for (const kind of ['new', 'changed'] as const) {
		const group = useful.filter(({ preview }) => preview.kind === kind);
		if (group.length === 0) continue;
		const section = parent.createDiv({ cls: 'seen-and-noted-review' });
		const head = section.createEl('label', { cls: 'seen-and-noted-review-head' });
		const all = head.createEl('input', { type: 'checkbox' });
		head.createSpan({ text: t(kind === 'new' ? 'reviewNew' : 'reviewChanged', { count: group.length }) });
		const list = section.createDiv({ cls: 'seen-and-noted-review-list' });
		const boxes = new Map<string, HTMLInputElement>();
		const buttons = new Map<string, HTMLElement>();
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
			for (const { key, match: { title, title: { elsewhere }, taken }, name, preview, conflicts } of group.slice(shown, shown + PAGE)) {
				const row = list.createEl('label', { cls: 'seen-and-noted-review-row' });
				const box = row.createEl('input', { type: 'checkbox' });
				box.checked = !refused.has(key);
				box.addEventListener('change', () => { choose(key, box.checked); refresh(); });
				boxes.set(key, box);
				row.createSpan({ text: title.year ? `${name} (${title.year})` : name });
				row.createSpan({ cls: 'seen-and-noted-muted', text: [describe(preview, conflicts.length > 0), elsewhere ? t('elsewhereOnly', { name: ELSEWHERE_NAMES[elsewhere.source] }) : ''].filter(Boolean).join(' · ') });
				if (!taken) continue;
				const line = row.createSpan({ cls: 'seen-and-noted-review-taken' });
				// The same name and year as in the file: saying it again would explain nothing
				const isSame = !taken.isPicked && taken.title === name && taken.year === String(title.year ?? '');
				line.createSpan({ cls: 'seen-and-noted-muted', text: isSame ? t('reviewNamesakes') : t(taken.isPicked ? 'reviewPicked' : 'reviewTaken', { title: taken.year ? `${taken.title} (${taken.year})` : taken.title }) });
				const button = line.createEl('button', { cls: 'seen-and-noted-link', text: t('reviewReplace'), attr: { type: 'button', 'aria-label': `${t('reviewReplace')} ${taken.title}` } });
				button.addEventListener('click', event => {
					event.preventDefault();
					onReplace(key, taken);
				});
				buttons.set(key, button);
			}
			shown += PAGE;
			more.remove();
			if (shown >= group.length) return;
			more.setText(t('reviewMore', { count: group.length - shown }));
			list.append(more);
		};
		more.addEventListener('click', showMore);
		showMore();
		// Back to the title that was changed, wherever it was
		while (!boxes.has(focusOn) && shown < group.length && group.some(({ key }) => key === focusOn)) showMore();
		boxes.get(focusOn)?.closest('.seen-and-noted-review-row')?.scrollIntoView({ block: 'center' });
		buttons.get(focusOn)?.focus({ preventScroll: true });
		refresh();
	}
	const same = lines.length - useful.length;
	if (same > 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('reviewSame', { count: same }) });
	update();
}
