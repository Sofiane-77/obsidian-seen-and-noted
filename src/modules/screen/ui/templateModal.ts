import { ModuleModal } from '../../../core/modal';
import { AbstractInputSuggest, normalizePath, Notice, Setting, TFile, type App } from 'obsidian';
import { newNoteProperties, type TmdbDetails } from '../domain/properties';
import type { MediaType } from '../domain/media';
import { inOrder } from '../domain/inOrder';
import { LIST_FORMATS, type ListFormat } from '../domain/propertyMap';
import { PROPERTIES, USUAL_ORDER, noteMap } from '../domain/noteProperties';
import { DEFAULT_FILE_NAME, DEFAULT_TAGS, VARIABLES } from '../domain/template';
import { t } from '../i18n';
import { propertyLabel } from './propertyText';
import type { ScreenModule } from '../module';
import { buttonLine, section } from './components';
import { renderPropertyOrder } from './propertyOrder';

const MOVIE: TmdbDetails = {
	id: 949, title: 'Heat', original_title: 'Heat', original_language: 'en', origin_country: ['US'], release_date: '1995-12-15', runtime: 170, vote_average: 7.9, popularity: 60,
	poster_path: '/heat.jpg', release_dates: { results: [{ iso_3166_1: 'FR', release_dates: [{ certification: '12', type: 3 }] }] }, genres: [{ name: 'Crime' }, { name: 'Action' }], budget: 60000000, revenue: 187436818,
	credits: { cast: [{ id: 1, name: 'Al Pacino' }, { id: 2, name: 'Robert De Niro' }], crew: [{ id: 3, name: 'Michael Mann', job: 'Director' }] },
	production_companies: [{ name: 'Warner Bros. Pictures' }],
};

const SHOW: TmdbDetails = {
	id: 1396, name: 'Breaking Bad', original_name: 'Breaking Bad', original_language: 'en', origin_country: ['US'], first_air_date: '2008-01-20', last_air_date: '2013-09-29', vote_average: 8.9, popularity: 200,
	poster_path: '/breaking-bad.jpg', genres: [{ name: 'Drama' }, { name: 'Crime' }], number_of_seasons: 5, number_of_episodes: 62, seasons: [7, 13, 13, 13, 16].map((count, i) => ({ season_number: i + 1, episode_count: count })), status: 'Ended',
	credits: { cast: [{ id: 1, name: 'Bryan Cranston' }, { id: 2, name: 'Aaron Paul' }], crew: [] },
	production_companies: [{ name: 'Sony Pictures Television' }],
};

class NoteSuggest extends AbstractInputSuggest<TFile> {
	constructor(app: App, input: HTMLInputElement, private readonly onPick: (path: string) => void) {
		super(app, input);
	}

	protected getSuggestions(query: string): TFile[] {
		const text = query.toLowerCase();
		return this.app.vault.getMarkdownFiles().filter(({ path }) => path.toLowerCase().includes(text)).slice(0, 30);
	}

	renderSuggestion(file: TFile, element: HTMLElement): void {
		element.setText(file.path);
	}

	selectSuggestion(file: TFile): void {
		this.setValue(file.path);
		this.onPick(file.path);
		this.close();
	}
}

// Everything here is about new notes, except the last button
export class TemplateModal extends ModuleModal {
	private preview!: HTMLElement;
	private rendering = 0;
	private isOrdering = false;
	private shown: MediaType = 'Movie';

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClasses(['seen-and-noted-modal', 'seen-and-noted-template']);
		this.setTitle(t('template'));
		this.render();
	}

	onClose(): void {
		this.rendering++;
		this.contentEl.empty();
	}

	private async save(): Promise<void> {
		await this.plugin.saveSettings();
		await this.showPreview();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		const scroll = this.modalEl.scrollTop;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('templateDescription') });

		new Setting(contentEl).setClass('seen-and-noted-field').setName(t('fileName')).setDesc(t('fileNameDescription')).addText(text => text.setPlaceholder(DEFAULT_FILE_NAME)
			.setValue(settings.fileName).onChange(value => { settings.fileName = value.trim(); void this.save(); }));
		new Setting(contentEl).setClass('seen-and-noted-field').setName(t('tags')).addText(text => text.setPlaceholder(DEFAULT_TAGS)
			.setValue(settings.tags).onChange(value => { settings.tags = value.trim(); void this.save(); }));
		new Setting(contentEl).setClass('seen-and-noted-field').setName(t('listFormat')).setDesc(t('listFormatDescription')).addDropdown(dropdown => {
			LIST_FORMATS.forEach(format => { dropdown.addOption(format, t(`listFormat.${format}`)); });
			dropdown.setValue(settings.listFormat).onChange(value => { settings.listFormat = value as ListFormat; void this.save(); });
		});

		this.renderFile(contentEl, 'Movie', t(settings.hasShowTemplate ? 'templateMovies' : 'templateFile'), t('templateFileDescription'));
		new Setting(contentEl).setClass('mod-toggle').setName(t('showTemplate')).setDesc(t('showTemplateHelp')).addToggle(toggle => {
			toggle.toggleEl.dataset['field'] = 'show-template';
			toggle.setValue(settings.hasShowTemplate).onChange(value => {
				settings.hasShowTemplate = value;
				// Nothing changes until another one is chosen
				if (value) settings.showTemplatePath ||= settings.templatePath;
				this.shown = value ? 'Series' : 'Movie';
				void this.save();
				this.render();
				this.contentEl.querySelector<HTMLElement>('[data-field="show-template"]')?.focus();
			});
		});
		if (settings.hasShowTemplate) this.renderFile(contentEl, 'Series', t('templateShows'));
		const help = contentEl.createEl('details', { cls: 'seen-and-noted-variables' });
		help.createEl('summary', { text: t('variables') });
		help.createEl('p', { cls: 'seen-and-noted-muted', text: VARIABLES.map(name => `{{${name}}}`).join('  ') });

		const names = section(contentEl, t('properties'));
		names.createEl('p', { cls: 'seen-and-noted-muted', text: t('propertiesDescription') });
		buttonLine(names)
			.addButton(button => button.setButtonText(t('frenchNames')).onClick(() => void this.setNames(Object.fromEntries(PROPERTIES.map(({ name, french }) => [name, french])))))
			.addButton(button => button.setButtonText(t('defaultNames')).onClick(() => void this.setNames({})));
		const table = names.createDiv({ cls: 'seen-and-noted-properties' });
		for (const property of PROPERTIES) this.renderProperty(table, property);

		this.renderOrder(names);

		const preview = section(contentEl, t('preview'));
		new Setting(preview).setClass('seen-and-noted-field').setName(t('previewOf')).addDropdown(dropdown => {
			dropdown.addOption('Movie', t('movie')).addOption('Series', t('show')).setValue(this.shown).onChange(value => { this.shown = value as MediaType; void this.showPreview(); });
			dropdown.selectEl.dataset['field'] = 'preview-type';
		});
		this.preview = preview.createEl('pre', { cls: 'seen-and-noted-preview' });
		const existing = section(contentEl, t('existingNotes'));
		existing.createEl('p', { cls: 'seen-and-noted-muted', text: t('existingNotesDescription') });
		let isSure = false;
		new Setting(existing).addButton(button => button.setButtonText(t('convertNotes')).onClick(() => {
			if (!isSure) {
				isSure = true;
				button.buttonEl.addClass('mod-warning');
				button.setButtonText(t('convertConfirm', { count: plugin.library.all().length }));
				return;
			}
			button.setDisabled(true);
			void plugin.updates.convertNotes().then(count => {
				if (count !== null) new Notice(t('refreshed', { count }));
				if (this.contentEl.hasChildNodes()) this.render();
			});
		}));
		this.modalEl.scrollTop = scroll;
		void this.showPreview();
	}

	private renderFile(parent: HTMLElement, type: MediaType, name: string, description = ''): void {
		const { settings } = this.plugin;
		const field = type === 'Movie' ? 'templatePath' : 'showTemplatePath';
		const setPath = (path: string) => {
			settings[field] = path ? normalizePath(path) : '';
			if (settings.hasShowTemplate) this.show(type);
			void this.save();
		};
		const row = new Setting(parent).setClass('seen-and-noted-field').setName(name).setDesc(description).addText(text => {
			text.setPlaceholder(t('noTemplate')).setValue(settings[field]).onChange(value => setPath(value.trim()));
			text.inputEl.dataset['field'] = field;
			new NoteSuggest(this.app, text.inputEl, setPath);
		});
		const isFree = !settings[field] || (type === 'Series' && settings.showTemplatePath === settings.templatePath);
		if (isFree) row.addButton(button => button.setButtonText(t('createTemplate')).onClick(() => void this.plugin.run(() => this.createExample(type))));
	}

	private show(type: MediaType): void {
		this.shown = type;
		const select = this.contentEl.querySelector<HTMLSelectElement>('[data-field="preview-type"]');
		if (select) select.value = type;
	}

	// Closed until it is wanted: most people never need it
	private renderOrder(parent: HTMLElement): void {
		const { settings } = this.plugin;
		const details = parent.createEl('details', { cls: 'seen-and-noted-order-names' });
		details.open = this.isOrdering;
		details.addEventListener('toggle', () => { this.isOrdering = details.open; });
		details.createEl('summary', { text: t('propertyOrder') });
		const help = new Setting(details).setDesc(t('propertyOrderHelp'));
		const set = (order: string[]) => {
			settings.propertyOrder = order.some((name, i) => name !== USUAL_ORDER[i]) ? order : [];
			help.controlEl.toggle(settings.propertyOrder.length > 0);
			void this.save();
		};
		help.addButton(button => button.setButtonText(t('usualOrder')).onClick(() => { set([]); this.render(); }));
		help.controlEl.toggle(settings.propertyOrder.length > 0);
		const label = (name: string) => name === 'aliases' ? 'Alias' : propertyLabel(name);
		renderPropertyOrder(details, inOrder(USUAL_ORDER, settings.propertyOrder), name => !settings.hiddenProperties.includes(name), label, set);
	}

	private renderProperty(parent: HTMLElement, { name, isRequired }: typeof PROPERTIES[number]): void {
		const { settings } = this.plugin;
		const row = parent.createDiv({ cls: 'seen-and-noted-property' });
		const label = propertyLabel(name);
		const checkbox = row.createEl('input', { type: 'checkbox', attr: { 'data-property': name, 'aria-label': isRequired ? t('requiredProperty', { name: label }) : label } });
		checkbox.checked = isRequired === true || !settings.hiddenProperties.includes(name);
		checkbox.disabled = isRequired === true;
		checkbox.addEventListener('change', () => {
			settings.hiddenProperties = checkbox.checked ? settings.hiddenProperties.filter(other => other !== name) : [...settings.hiddenProperties, name];
			void this.save();
			this.render();
			this.contentEl.querySelector<HTMLElement>(`[data-property="${name}"]`)?.focus();
		});
		row.createSpan({ text: label });
		const input = row.createEl('input', { type: 'text', value: settings.propertyNames[name] ?? '', placeholder: name, attr: { 'aria-label': t('propertyName', { name: label }) } });
		const problem = row.createDiv({ cls: 'seen-and-noted-problem', attr: { role: 'alert' } });
		// Once the name is complete, not at every letter
		input.addEventListener('change', () => {
			const value = input.value.trim();
			const found = noteMap(settings).checkName(name, value);
			problem.setText(found ? t(`name.${found}`) : '');
			if (found) return;
			this.plugin.library.renameProperty(name, value);
			void this.save();
		});
	}

	private async setNames(names: Record<string, string>): Promise<void> {
		for (const { name } of PROPERTIES) this.plugin.library.renameProperty(name, names[name] ?? '');
		await this.plugin.saveSettings();
		this.render();
	}

	private async createExample(type: MediaType): Promise<void> {
		const isMovie = type === 'Movie';
		const path = `${t(isMovie ? 'templateName' : 'showTemplateName')}.md`;
		if (!this.app.vault.getAbstractFileByPath(path)) await this.app.vault.create(path, t(isMovie ? 'templateExample' : 'showTemplateExample'));
		this.plugin.settings[isMovie ? 'templatePath' : 'showTemplatePath'] = path;
		this.shown = type;
		await this.plugin.saveSettings();
		new Notice(t('templateCreated', { path }));
		this.render();
	}

	private async showPreview(): Promise<void> {
		const rendering = ++this.rendering;
		const { plugin } = this;
		const example = this.shown === 'Movie' ? MOVIE : SHOW;
		const properties = newNoteProperties(this.shown, { ...example, overview: t(this.shown === 'Movie' ? 'exampleOverview' : 'exampleShowOverview') }, { status: 'Watched', rating: 4.5, watched: ['2026-12-20'] }, plugin.language(), plugin.settings.country);
		const { name, content, problem } = await plugin.library.compose(this.shown, example.id, properties);
		if (rendering !== this.rendering) return;
		this.preview.setText(`${problem ? `⚠ ${problem}\n\n` : ''}${name}.md\n\n${content}`);
	}
}
