import { previewImport, type Preview } from '../domain/importPreview';
import { formatDate, formatRating, statusLabel, t } from '../i18n';
import { nameOf, type Match, type MatchResult } from '../importer';
import type SeenAndNotedPlugin from '../main';
import { runPool } from '../pool';

const PAGE = 100;
interface Line { key: string; match: Match; name: string; preview: Preview }

function describe({ status, rating, dates, starts, episodes, episodeDates, hasMoreEpisodes, hasDetails, hasText, planned }: Preview): string {
	return [
		status ? statusLabel(status) : '',
		rating === null ? '' : formatRating(rating),
		dates > 0 ? t('previewDates', { count: dates }) : '',
		starts > 0 ? t('previewStarts', { count: starts }) : '',
		episodes > 0 ? t('previewEpisodes', { count: episodes }) : hasMoreEpisodes ? t('previewMoreEpisodes') : '',
		episodeDates > 0 && episodes === 0 ? t('previewEpisodeDates', { count: episodeDates }) : '',
		hasDetails ? t('previewDetails') : '',
		planned ? t('plannedFor', { date: formatDate(planned) }) : '',
		hasText ? t('previewText') : '',
	].filter(Boolean).join(' · ');
}

// Everything the import would write, to tick or not. "refused" keeps what was unticked.
// The notes where a comment would go, by path. Only the import with comments reads them.
export async function readNotes(plugin: SeenAndNotedPlugin, { matches }: MatchResult): Promise<Map<string, string>> {
	const texts = new Map<string, string>();
	await runPool(Array.from(matches.values()).filter(({ title }) => title.comment), 8, async ({ type, id }) => {
		const known = plugin.library.find(type, id);
		const file = known && plugin.library.file(known);
		if (file) texts.set(file.path, await plugin.app.vault.cachedRead(file));
	});
	return texts;
}

export function renderReview(parent: HTMLElement, plugin: SeenAndNotedPlugin, { matches }: MatchResult, writesComments: boolean, texts: Map<string, string>, refused: Set<string>, onChange: (count: number) => void): void {
	const lines = Array.from(matches, ([key, match]): Line => {
		const known = plugin.library.find(match.type, match.id);
		return { key, match, name: known?.title ?? nameOf(match.title), preview: previewImport(known ? plugin.library.frontmatter(known) : null, match.type, match.title, writesComments, known ? texts.get(known.path) : '') };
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
			for (const { key, match: { title }, name, preview } of group.slice(shown, shown + PAGE)) {
				const row = list.createEl('label', { cls: 'seen-and-noted-review-row' });
				const box = row.createEl('input', { type: 'checkbox' });
				box.checked = !refused.has(key);
				box.addEventListener('change', () => { choose(key, box.checked); refresh(); });
				boxes.set(key, box);
				row.createSpan({ text: title.year ? `${name} (${title.year})` : name });
				row.createSpan({ cls: 'seen-and-noted-muted', text: describe(preview) });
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
