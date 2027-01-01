import { Notice } from 'obsidian';
import { isKnownStatus, isSameStatus, meaningOf, type OwnStatus, type Media } from '../domain/media';
import { type Frontmatter } from '../domain/frontmatter';
import { normalize } from '../domain/search';
import { formatRating, inEveryLanguage, t } from '../i18n';
import { criteriaAverage as averageOfCriteria, criteriaProperty, isSameCriterion, parseCriteria, withCriterionRenamed } from '../domain/criteria';
import { fieldKey, foundFields, fieldRenamed, fieldRenamedBack, fieldTakenBack, withRenamedOptions, type OwnField } from '../domain/fields';
import { importedFields, importedValue, type ImportedField } from '../domain/importedFields';
import { readBlocks } from '../domain/kept';
import { withWord, wordIn } from '../domain/search';
import { isPriority, priorityField, priorityWord } from '../domain/priority';
import { type SettingStep } from '../domain/history';
import { runPool } from '../../../core/pool';
import { givable } from '../domain/rating';
import type { ScreenModule } from '../module';

const isEmptyValue = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

// What the person adds to the notes: their fields, their criteria, the priority and their own statuses
export class UserFields {
	constructor(private readonly plugin: ScreenModule) {}

	// A property of the user, under its own name
	async setField(media: Media, field: OwnField, value: unknown): Promise<void> {
		await this.plugin.titles.edit(media, field.label || field.name, { [field.name]: value });
	}

	// Null takes the rating of this.plugin criterion away
	async setCriterion(media: Media, name: string, rating: number | null): Promise<void> {
		const { criteria, criteriaAverage } = this.plugin.settings;
		await this.plugin.titles.edit(media, rating === null ? t('change.criterion', { name }) : `${name} · ${formatRating(rating)}`, current => {
			const lines = criteriaProperty(current['rating_details'], name, rating, criteria);
			const average = criteriaAverage === 'auto' ? averageOfCriteria(parseCriteria(lines)) : null;
			return { rating_details: lines, ...(average === null ? {} : { Rating: givable(average) }) };
		});
	}

	// Its property has another name now, or one of its choices: the notes follow
	async changeField(before: OwnField, next: OwnField, renames: [string, string][] = []): Promise<void> {
		const { name: from } = before;
		const { name: to } = next;
		const moved = (value: unknown) => withRenamedOptions(value, renames);
		const titles = this.plugin.library.all().filter(({ own }) => !isEmptyValue(own?.[from]) && (from !== to || JSON.stringify(moved(own?.[from])) !== JSON.stringify(own?.[from])));
		const what = [...(from === to ? [] : [[from, to]]), ...renames].map(([old, now]) => `${old} → ${now}`).join(' · ');
		await this.changeWithSetting(titles, what, () => current => from === to ? { [from]: moved(current[from]) } : isEmptyValue(current[to]) ? { [to]: moved(current[from]), [from]: undefined } : {},
			{ kind: 'setting', what: 'field', from, to, options: before.options, renames, before, after: next }, () => {
				this.plugin.settings.ownFields = this.plugin.settings.ownFields.map(field => field.name !== from ? field : from === to ? next : fieldRenamed(before, next));
				this.moveField(next, from, to, renames);
			});
	}

	// The sort, the groups and the saved views that used it
	private moveField(field: OwnField, from: string, to: string, renames: [string, string][]): void {
		const { settings } = this.plugin;
		const names = [field.name, field.label, from, to, ...field.was ?? []].filter(Boolean);
		const key = <T extends string>(value: T) => value === fieldKey(from) ? fieldKey(to) : value;
		const queried = (query: string) => {
			for (const name of names) for (const [old, now] of renames) if (normalize(wordIn(query, name)) === normalize(old)) return withWord(query, name, now);
			return query;
		};
		settings.sort = key(settings.sort);
		settings.libraryGroup = key(settings.libraryGroup);
		settings.views = settings.views.map(view => ({ ...view, sort: key(view.sort), group: key(view.group), query: queried(view.query) }));
	}

	async renameCriterion(from: string, to: string): Promise<void> {
		const titles = this.plugin.library.all().filter(media => parseCriteria(this.plugin.library.notes.frontmatter(media)['rating_details']).some(({ name }) => isSameCriterion(name, from)));
		await this.changeWithSetting(titles, `${from} → ${to}`, () => current => ({ rating_details: withCriterionRenamed(current['rating_details'], from, to) }),
			{ kind: 'setting', what: 'criterion', from, to }, () => { this.plugin.settings.criteria = this.plugin.settings.criteria.map(name => name === from ? to : name); });
	}

	// The notes and the setting that goes with them, undone together
	private async changeWithSetting(titles: Media[], what: string, change: (media: Media) => (current: Frontmatter) => Frontmatter, step: SettingStep | null, apply: () => void): Promise<void> {
		const label = titles.length > 0 ? `${t('count', { count: titles.length })} · ${what}` : what;
		await this.plugin.bulkRunner.changeMany(titles, () => label, media => this.plugin.titles.edit(media, what, change(media)), async () => {
			if (!step) return;
			apply();
			await this.plugin.saveSettings();
			this.plugin.changes.record(what, () => this.settingBack(step), { steps: [step], inBatch: true });
		});
	}

	// False: it was changed again since
	async settingBack({ what, from, to, options, renames = [], before, after }: SettingStep): Promise<boolean> {
		const { settings } = this.plugin;
		if (what === 'field') {
			const field = settings.ownFields.find(({ name }) => name === to);
			if (!field) return false;
			const named = from === to ? field : fieldRenamedBack(field, from);
			// Older entries of the history only kept the choices
			const back = before && after ? fieldTakenBack(named, before, after) : { ...named, ...(options && { options }) };
			settings.ownFields = settings.ownFields.flatMap(other => other !== field ? [other] : from ? [back] : []);
			if (from) this.moveField(back, to, from, renames.map(([old, now]): [string, string] => [now, old]));
		} else {
			if (!settings.criteria.includes(to)) return false;
			settings.criteria = settings.criteria.map(name => name === to ? from : name);
		}
		await this.plugin.saveSettings();
		return true;
	}

	// The folded blocks of the imports, field by field. Only the notes that have a callout are read.
	async importedFields(): Promise<ImportedField[]> {
		const { vault, metadataCache } = this.plugin.app;
		const files = this.plugin.library.all().flatMap(media => {
			const file = this.plugin.library.notes.file(media);
			return file && metadataCache.getFileCache(file)?.sections?.some(({ type }) => type === 'callout') ? [file] : [];
		});
		const notes: { path: string; blocks: ReturnType<typeof readBlocks> }[] = [];
		await runPool(files, 16, async file => { notes.push({ path: file.path, blocks: readBlocks(await vault.cachedRead(file)) }); });
		const tags = inEveryLanguage('extra.tags').map(name => name.toLowerCase());
		return importedFields(notes, name => tags.includes(name.toLowerCase()));
	}

	// The notes where this.plugin field has nothing yet
	fillable(field: OwnField, { values }: ImportedField): Media[] {
		const { name } = field;
		return this.plugin.library.all().filter(({ path, own }) => { const text = values.get(path); return text !== undefined && isEmptyValue(own?.[name]) && !isEmptyValue(this.valueFor(field, text)); });
	}

	// What the user already wrote is never replaced. isNew: the sheet gets the field too
	async fillField(field: OwnField, found: ImportedField, isNew: boolean): Promise<void> {
		const { name, label } = field;
		await this.plugin.library.notes.asPartOfImport(() => this.changeWithSetting(this.fillable(field, found), label || name, ({ path }) => current => isEmptyValue(current[name]) ? { [name]: this.valueFor(field, found.values.get(path) ?? '') } : {},
			isNew ? { kind: 'setting', what: 'field', from: '', to: name } : null, () => { this.plugin.settings.ownFields = [...this.plugin.settings.ownFields, field]; }));
	}

	// The word of another plugin can be in another language
	private valueFor(field: OwnField, text: string): ReturnType<typeof importedValue> {
		return importedValue(field.kind, field.kind === 'choice' && isPriority(field) ? priorityWord(field.options, text) : text);
	}

	// Ready in one click. The notes that already have one keep it, with their words.
	async addPriority(): Promise<void> {
		const { ownFields, propertyNames, formerNames } = this.plugin.settings;
		const levels = (['high', 'medium', 'low'] as const).map(level => t(`priority.${level}`));
		const known = foundFields(this.plugin.library.all().map(media => this.plugin.library.notes.frontmatter(media)), propertyNames, formerNames).find(isPriority);
		const words = known ? known.options.filter(word => !levels.some(level => priorityWord(levels, word) === level)) : [];
		const field = priorityField(t('extra.priority'), known && words.length > 0 ? known.options : levels, known?.name);
		if (!ownFields.some(isPriority)) this.plugin.settings.ownFields = [field, ...ownFields];
		await this.plugin.saveSettings();
		const own = this.plugin.settings.ownFields.find(isPriority) ?? field;
		const imported = (await this.importedFields()).find(isPriority);
		if (imported && this.fillable(own, imported).length > 0) await this.fillField(own, imported, false);
	}

	// Off the sheet. The notes keep it.
	async removePriority(): Promise<void> {
		this.plugin.settings.ownFields = this.plugin.settings.ownFields.filter(field => !isPriority(field));
		await this.plugin.saveSettings();
	}

	private withStatus(status: string): Media[] {
		return this.plugin.library.all().filter(({ statusText }) => isSameStatus(statusText, status));
	}

	// Words written by hand, or left by a status removed since
	foundStatuses(): Map<string, number> {
		const found = new Map<string, number>();
		for (const { statusText } of this.plugin.library.all()) if (statusText && !isKnownStatus(statusText)) found.set(statusText, (found.get(statusText) ?? 0) + 1);
		return found;
	}

	countStatus(status: string): number {
		return this.withStatus(status).length;
	}

	// Null for one of them: added, or removed. False: nothing was done
	async saveOwnStatus(before: OwnStatus | null, after: OwnStatus | null, isReplaced = true): Promise<boolean> {
		const { settings } = this.plugin;
		const isRenamed = before !== null && after !== null && before.name !== after.name;
		if (before && (isRenamed || (!after && isReplaced))) {
			const titles = this.withStatus(before.name);
			// The notes first: they can be busy, and the status is needed until they are done
			const count = titles.length === 0 ? 0 : await this.plugin.bulkRunner.bulk(titles, 4, async ({ type }) => ({ Status: after?.name ?? meaningOf(before.name, type) }));
			if (count === null) return false;
			if (count > 0) new Notice(t('refreshed', { count }));
		}
		const { ownStatuses } = settings;
		settings.ownStatuses = !before ? [...ownStatuses, ...(after ? [after] : [])] : ownStatuses.flatMap(status => status.name !== before.name ? status : after ?? []);
		if (before) {
			settings.hiddenStatuses = settings.hiddenStatuses.flatMap(name => name !== before.name ? name : after?.name ?? []);
			if (after) settings.views = settings.views.map(view => view.status === before.name ? { ...view, status: after.name } : view);
		}
		await this.plugin.saveSettings();
		this.plugin.library.invalidate();
		return true;
	}
}
