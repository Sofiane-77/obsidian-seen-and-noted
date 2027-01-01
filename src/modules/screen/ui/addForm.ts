import { Platform, Setting } from 'obsidian';
import { dayBefore, toLocalDate } from '../domain/dates';
import { meaningOf, shownStatuses, WATCHED_STATUSES, type MediaType } from '../domain/media';
import { toList } from '../domain/frontmatter';
import type { UserChoices } from '../domain/properties';
import { formatDate, statusLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import { UserError } from '../../../core/userError';
import { buttonLine } from './components';
import { companyInputs } from './nameSuggest';
import { starInput } from './stars';

export function renderAddForm(parent: HTMLElement, plugin: ScreenModule, type: MediaType, onSave: (choices: UserChoices) => Promise<unknown>, onBack: () => void, onAdded: () => void): void {
	parent.addClass('seen-and-noted-add-form');
	const today = toLocalDate(new Date());
	const statuses = shownStatuses(plugin.settings.hiddenStatuses, undefined, type);
	const usual = type === 'Movie' ? 'Watched' : 'In Progress';
	let status = statuses.includes(usual) ? usual : 'Watchlist';
	let rating: number | null = null;

	new Setting(parent).setName(t('status')).addDropdown(dropdown => {
		statuses.forEach(value => { dropdown.addOption(value, statusLabel(value)); });
		dropdown.setValue(status).onChange(value => { status = value; toggle(); });
	});
	if (plugin.shows('ratings')) starInput(new Setting(parent).setName(t('rating')).controlEl, plugin, rating, value => rating = value, true);
	const dateSetting = new Setting(parent).setName(t('viewingDate')).setDesc(t('noDate'));
	const date = dateSetting.controlEl.createEl('input', { type: 'date', value: today, attr: { max: today, 'aria-label': t('viewingDate') } });
	// A movie begun one evening and finished after midnight, or another day
	const startSetting = new Setting(parent).setName(t('startedOn'));
	const started = startSetting.controlEl.createEl('input', { type: 'date', attr: { 'aria-label': t('startedOn') } });
	let isStartTyped = false;
	let isStartShown = false;
	started.addEventListener('input', () => { isStartTyped = true; });
	const companySetting = new Setting(parent).setName(t('company')).setClass('seen-and-noted-company');
	const company = companyInputs(companySetting.controlEl, plugin, plugin.company.companyOn(today), '');
	const commentSetting = new Setting(parent).setName(t('comment')).setClass('seen-and-noted-add-comment');
	const comment = commentSetting.controlEl.createEl('textarea', { attr: { rows: '2', placeholder: t('commentIdea'), 'aria-label': t('comment') } });
	commentSetting.settingEl.toggle(plugin.shows('viewingNotes'));
	// A phone shows what everyone fills in. The rest is one touch away, unless something is already written there.
	const more = Platform.isPhone ? parent.createEl('details', { cls: 'seen-and-noted-more-fields' }) : null;
	if (more) {
		more.createEl('summary', { text: t('moreDetails') });
		more.append(startSetting.settingEl, companySetting.settingEl, commentSetting.settingEl);
		more.open = plugin.shows('company') && company.people.value !== '';
	}
	const toggle = () => {
		const isSeen = WATCHED_STATUSES.includes(meaningOf(status));
		commentSetting.setDesc(isSeen && date.value ? '' : t('commentInText'));
		dateSetting.settingEl.toggle(isSeen);
		const isBegun = meaningOf(status) === 'In Progress';
		isStartShown = type === 'Movie' && plugin.shows('viewingStart') && (isBegun || (isSeen && date.value !== ''));
		startSetting.setDesc(isBegun ? '' : t('startEmpty')).settingEl.toggle(isStartShown);
		started.max = isBegun ? today : dayBefore(date.value || today);
		if (!isStartTyped) started.value = isBegun ? today : '';
		companySetting.settingEl.toggle(isSeen && plugin.shows('company'));
		if (!more) return;
		// The only date of a movie that is not finished
		if (isBegun) more.before(startSetting.settingEl);
		else more.querySelector('summary')?.after(startSetting.settingEl);
		more.toggle((isStartShown && !isBegun) || (isSeen && plugin.shows('company')) || plugin.shows('viewingNotes'));
	};
	date.addEventListener('input', toggle);
	toggle();

	buttonLine(parent)
		.addButton(button => button.setButtonText(t('back')).onClick(onBack))
		.addButton(button => button.setButtonText(t('save')).setCta().onClick(async () => {
			button.setDisabled(true);
			const isAdded = await plugin.run(async () => {
				const start = isStartShown ? started.value : '';
				if (date.value > today || start > today) throw new UserError(t('futureDate'));
				const watched = WATCHED_STATUSES.includes(meaningOf(status)) && date.value ? [date.value] : [];
				if (watched[0] && start > watched[0]) throw new UserError(t('startTooLate', { date: formatDate(watched[0]) }));
				await onSave({ status, rating, watched, started: start || undefined, people: toList(company.people.value), place: company.place.value.trim(), comment: comment.value });
			});
			if (isAdded) onAdded();
			else button.setDisabled(false);
		}));
}
