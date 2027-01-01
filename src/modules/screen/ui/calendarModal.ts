import { ModuleModal } from '../../../core/modal';
import { normalizePath, Platform, Setting, TFile } from 'obsidian';
import { chosenReleases, REMINDERS, writeCalendar, type Reminder } from '../domain/calendar';
import { toLocalDate } from '../domain/dates';
import { planReleases } from '../domain/plan';
import type { Release } from '../domain/schedule';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { TmdbError } from '../providers/tmdb';
import { buttonLine } from './components';

export class CalendarModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private releases: Release[] | null = null) {
		super(plugin);
	}

	private problem = '';

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('calendar'));
		if (this.releases) return this.render(this.releases);
		this.contentEl.setText(t('loading'));
		void this.plugin.run(async () => {
			const { releases, failed, error } = await this.plugin.schedule();
			// A title that TMDB no longer has does not prevent the others
			const isGone = error instanceof TmdbError && error.code === 'not-found';
			if (failed > 0 && releases.length === 0 && !isGone) throw error;
			if (failed > 0) this.problem = t('partial', { count: failed, reason: this.plugin.describeError(error) });
			this.releases = releases;
			if (this.contentEl.isConnected) this.render(releases);
		}).then(isDone => { if (!isDone) this.close(); });
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(announced: Release[]): void {
		const { contentEl, plugin } = this;
		const plans = plugin.shows('plan') ? planReleases(plugin.library.all(), toLocalDate(new Date())) : [];
		const releases = [...plans, ...announced];
		const { calendar } = plugin.settings;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('calendarHelp') });
		if (this.problem) contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: this.problem });
		const films = announced.filter(({ episodes }) => episodes.length === 0).length;
		new Setting(contentEl).setName(t('calendarEpisodes')).setDesc(t('calendarDates', { count: announced.length - films })).addToggle(toggle => toggle.setValue(calendar.episodes).onChange(value => { calendar.episodes = value; update(); }));
		new Setting(contentEl).setName(t('calendarFilms')).setDesc(t('calendarDates', { count: films })).addToggle(toggle => toggle.setValue(calendar.films).onChange(value => { calendar.films = value; update(); }));
		if (plans.length > 0) new Setting(contentEl).setName(t('plannedTitles')).setDesc(t('calendarDates', { count: plans.length })).addToggle(toggle => toggle.setValue(calendar.planned !== false).onChange(value => { calendar.planned = value; update(); }));
		new Setting(contentEl).setName(t('calendarReminder')).addDropdown(dropdown => {
			REMINDERS.forEach(reminder => { dropdown.addOption(reminder, t(`calendarReminder.${reminder}`)); });
			dropdown.setValue(calendar.reminder).onChange(value => { calendar.reminder = value as Reminder; update(); });
		});
		const reason = contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-calendar-none' });
		let start: HTMLButtonElement | null = null;
		new Setting(contentEl).addButton(button => {
			start = button.setButtonText(t('calendarCreate')).setCta().onClick(() => void plugin.run(async () => {
				const chosen = chosenReleases(releases, calendar);
				this.renderDone(await this.write(writeCalendar(chosen, calendar.reminder, t('calendarName'), new Date())), chosen.length);
			})).buttonEl;
		});
		// A button that does nothing says why
		const show = () => {
			const isEmpty = chosenReleases(releases, calendar).length === 0;
			if (start) start.disabled = isEmpty;
			reason.toggle(isEmpty);
			reason.setText(t(releases.length === 0 ? 'calendarNothing' : 'calendarNoneChosen'));
		};
		const update = () => {
			show();
			void plugin.keepSettings();
		};
		show();
	}

	// Always the same file: it only holds what was written here
	private async write(text: string): Promise<string> {
		const { app, library, settings } = this.plugin;
		const folder = normalizePath(`${settings.folder || '/'}/Export`);
		await library.notes.ensureFolder(folder);
		const path = `${folder}/${t('calendarFile')}.ics`;
		const file = app.vault.getAbstractFileByPath(path);
		if (file instanceof TFile) await app.vault.modify(file, text);
		else await app.vault.create(path, text);
		return path;
	}

	private renderDone(path: string, count: number): void {
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: t('calendarDone', { count }) });
		this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: path });
		this.contentEl.createEl('p', { text: t('calendarNext') });
		// Not in the public API, so only when they are there
		const { app } = this.plugin as unknown as { app: { showInFolder?(path: string): void; openWithDefaultApp?(path: string): void } };
		const setting = buttonLine(this.contentEl);
		if (Platform.isDesktopApp && app.showInFolder) setting.addButton(button => button.setButtonText(t('exportShow')).onClick(() => app.showInFolder?.(path)));
		if (app.openWithDefaultApp) setting.addButton(button => button.setButtonText(t('calendarOpen')).setCta().onClick(() => app.openWithDefaultApp?.(path)));
		else setting.addButton(button => button.setButtonText(t('close')).onClick(() => this.close()));
	}
}
