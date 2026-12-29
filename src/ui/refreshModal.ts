import { Modal, Setting } from 'obsidian';
import { toText } from '../domain/media';
import { PROPERTIES } from '../domain/propertyMap';
import { countChanges, withoutSkipped, type RefreshPreview } from '../domain/refreshPreview';
import { formatNumber, isFrench, t } from '../i18n';
import type SeenAndNotedPlugin from '../main';

const PAGE = 100;
const LONGEST = 240;

export function propertyLabel(name: string): string {
	if (name === 'aliases') return t('otherTitles');
	return isFrench() ? PROPERTIES.find(property => property.name === name)?.french ?? name : name;
}

export function valueText(value: unknown): string {
	const text = Array.isArray(value) ? value.map(toText).join(', ') : typeof value === 'number' ? formatNumber(value, 3) : toText(value);
	return text.length > LONGEST ? `${text.slice(0, LONGEST).trimEnd()}…` : text || '—';
}

export class RefreshModal extends Modal {
	constructor(private readonly plugin: SeenAndNotedPlugin) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('refresh'));
		this.render(false);
	}

	private render(onlyRunning: boolean): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		contentEl.empty();
		const all = plugin.library.all().filter(media => media.tmdbId !== null);
		// Nothing changes any more for a show that has ended. When a note does not say it, better ask.
		const running = all.filter(media => media.type === 'Series' && toText(plugin.library.frontmatter(media)['in_production']) !== 'No');
		const items = onlyRunning ? running : all;
		contentEl.createEl('p', { text: t('refreshDescription', { language: plugin.language(), count: items.length }) });
		if (running.length > 0 && running.length < all.length) {
			new Setting(contentEl).setName(t('refreshWhich')).addDropdown(dropdown => dropdown
				.addOption('all', t('refreshAllTitles', { count: all.length })).addOption('running', t('refreshRunning', { count: running.length }))
				.setValue(onlyRunning ? 'running' : 'all').onChange(value => {
					this.render(value === 'running');
					contentEl.querySelector('select')?.focus();
				}));
		}
		new Setting(contentEl).setName(t('translateTitle')).setDesc(t('translateTitleDescription'))
			.addToggle(toggle => toggle.setValue(settings.translateTitles).onChange(value => { settings.translateTitles = value; void plugin.saveSettings(); }));
		if (settings.refreshSkipped.length > 0) contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('refreshSkips', { names: settings.refreshSkipped.map(propertyLabel).join(', ') }) });
		new Setting(contentEl)
			.addButton(button => button.setButtonText(t('refreshNow')).setDisabled(items.length === 0).onClick(() => {
				this.close();
				void plugin.refreshAll(items);
			}))
			.addButton(button => button.setButtonText(t('seeChanges')).setCta().setDisabled(items.length === 0).onClick(() => {
				this.close();
				void plugin.previewRefresh(items).then(previews => previews && new RefreshPreviewModal(plugin, previews, items.length).open());
			}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

// What an update would write, to leave out some information or some titles
class RefreshPreviewModal extends Modal {
	// Titles left out, by path. They are only left out this time.
	private readonly refused = new Set<string>();
	private list!: HTMLElement;
	private apply!: HTMLButtonElement;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly previews: RefreshPreview[], private readonly total: number) {
		super(plugin.app);
	}

	onOpen(): void {
		const { contentEl, plugin, previews } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('seeChanges'));
		if (previews.length === 0) {
			contentEl.createEl('p', { text: t('refreshNothing') });
			new Setting(contentEl).addButton(button => button.setButtonText(t('close')).setCta().onClick(() => this.close()));
			return;
		}
		contentEl.createEl('p', { text: t('refreshFound', { count: previews.length, total: this.total }) });

		contentEl.createEl('h3', { text: t('refreshWhat') });
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('refreshWhatHelp') });
		const choices = contentEl.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-refresh-names' });
		for (const { name, count } of countChanges(previews)) {
			const label = choices.createEl('label');
			const box = label.createEl('input', { type: 'checkbox' });
			box.checked = !plugin.settings.refreshSkipped.includes(name);
			label.createSpan({ text: propertyLabel(name) });
			label.createSpan({ cls: 'seen-and-noted-muted', text: formatNumber(count) });
			box.addEventListener('change', () => {
				const others = plugin.settings.refreshSkipped.filter(other => other !== name);
				plugin.settings.refreshSkipped = box.checked ? others : [...others, name];
				void plugin.keepSettings();
				this.renderList();
			});
		}

		contentEl.createEl('h3', { text: t('refreshWhich') });
		this.list = contentEl.createDiv({ cls: 'seen-and-noted-review' });
		const footer = contentEl.createDiv({ cls: 'modal-button-container' });
		footer.createEl('button', { text: t('close'), attr: { type: 'button' } }).addEventListener('click', () => this.close());
		this.apply = footer.createEl('button', { cls: 'mod-cta', attr: { type: 'button' } });
		this.apply.addEventListener('click', () => {
			const chosen = this.wanted().filter(({ media }) => !this.refused.has(media.path));
			this.close();
			void plugin.applyRefresh(chosen);
		});
		this.renderList();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private changesOf({ after }: RefreshPreview): [string, unknown][] {
		return Object.entries(withoutSkipped(after, this.plugin.settings.refreshSkipped));
	}

	private wanted(): RefreshPreview[] {
		return this.previews.filter(preview => this.changesOf(preview).length > 0);
	}

	private renderList(): void {
		const wanted = this.wanted();
		this.list.empty();
		const head = this.list.createEl('label', { cls: 'seen-and-noted-review-head' });
		const all = head.createEl('input', { type: 'checkbox' });
		head.createSpan({ text: t('titleCount', { count: wanted.length }) });
		head.toggle(wanted.length > 0);
		const rows = this.list.createDiv({ cls: 'seen-and-noted-review-list' });
		rows.toggle(wanted.length > 0);
		if (wanted.length === 0) this.list.createEl('p', { cls: 'seen-and-noted-muted', text: t('refreshNoneLeft') });
		const boxes: HTMLInputElement[] = [];
		const update = () => {
			const count = wanted.filter(({ media }) => !this.refused.has(media.path)).length;
			all.checked = count === wanted.length;
			all.indeterminate = count > 0 && count < wanted.length;
			this.apply.setText(t('refreshApply', { count }));
			this.apply.disabled = count === 0;
		};
		const choose = (path: string, isChosen: boolean) => {
			if (isChosen) this.refused.delete(path);
			else this.refused.add(path);
		};
		all.addEventListener('change', () => {
			const { checked } = all;
			wanted.forEach(({ media }) => choose(media.path, checked));
			boxes.forEach(box => box.checked = checked);
			update();
		});

		let shown = 0;
		const more = createEl('button', { attr: { type: 'button' } });
		const showMore = () => {
			for (const preview of wanted.slice(shown, shown + PAGE)) {
				const { media } = preview;
				const changes = this.changesOf(preview);
				const row = rows.createDiv({ cls: 'seen-and-noted-refresh-row' });
				const box = row.createEl('input', { type: 'checkbox', attr: { 'aria-label': media.title } });
				box.checked = !this.refused.has(media.path);
				box.addEventListener('change', () => { choose(media.path, box.checked); update(); });
				boxes.push(box);
				const details = row.createEl('details');
				const summary = details.createEl('summary');
				summary.createSpan({ text: media.year ? `${media.title} (${media.year})` : media.title });
				summary.createDiv({ cls: 'seen-and-noted-muted', text: changes.map(([name]) => propertyLabel(name)).join(', ') });
				// Filled when it opens: hundreds of titles would be slow
				details.addEventListener('toggle', () => {
					if (!details.open || details.querySelector('dl')) return;
					const lines = details.createEl('dl');
					for (const [name, value] of changes) {
						lines.createEl('dt', { text: propertyLabel(name) });
						const line = lines.createEl('dd');
						line.createDiv({ cls: 'seen-and-noted-muted', text: t('valueBefore', { value: valueText(preview.before[name]) }) });
						line.createDiv({ text: t('valueAfter', { value: valueText(value) }) });
					}
				});
			}
			shown += PAGE;
			more.remove();
			if (shown >= wanted.length) return;
			more.setText(t('reviewMore', { count: wanted.length - shown }));
			rows.append(more);
		};
		more.addEventListener('click', showMore);
		showMore();
		update();
	}
}
