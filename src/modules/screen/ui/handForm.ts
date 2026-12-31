import { Setting } from 'obsidian';
import type { MediaType } from '../domain/media';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { UserError } from '../../../core/userError';
import { renderAddForm } from './addForm';

// For what TMDB does not know: only the title is needed
export function renderHandForm(parent: HTMLElement, plugin: SeenAndNotedPlugin, title: string, onBack: () => void, onAdded: () => void): void {
	const typed = /^(.*\S)\s*\(?\b((?:18|19|20)\d{2})\)?$/.exec(title);
	const values = { type: 'Movie' as MediaType, title: typed?.[1]?.replace(/\($/, '').trim() ?? title, year: typed?.[2] ?? '', minutes: '', episodes: '', directors: '', genres: '' };
	let image: File | null = null;
	parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('byHandHelp') });

	const text = (name: string, key: Exclude<keyof typeof values, 'type'>, isNumber = false, help = '') => new Setting(parent).setName(name).setDesc(help).addText(input => {
		input.setValue(values[key]).onChange(value => values[key] = value.trim());
		input.inputEl.setAttribute('aria-label', name);
		if (isNumber) Object.assign(input.inputEl, { type: 'number', min: '0' });
	});
	const first = text(t('byHandTitle'), 'title');
	new Setting(parent).setName(t('byHandType')).addDropdown(dropdown => dropdown.addOption('Movie', t('movie')).addOption('Series', t('show')).onChange(value => {
		values.type = value as MediaType;
		show();
	}));
	text(t('byHandYear'), 'year', true);
	const minutes = text(t('byHandMinutes'), 'minutes', true);
	const episodes = text(t('byHandEpisodes'), 'episodes', true);
	text(t('byHandDirector'), 'directors', false, t('byHandSeveral'));
	text(t('genres'), 'genres', false, t('byHandSeveral'));
	if (plugin.shows('ownPoster')) {
		const poster = new Setting(parent).setName(t('byHandPoster')).setDesc(t('ownPosterHelp'));
		const input = poster.controlEl.createEl('input', { type: 'file', cls: 'is-hidden', attr: { accept: 'image/*' } });
		poster.addButton(button => {
			button.setButtonText(t('ownPosterChoose')).onClick(() => input.click());
			input.addEventListener('change', () => {
				image = input.files?.[0] ?? null;
				poster.setDesc(image?.name ?? t('ownPosterHelp'));
			});
		});
	}

	const rest = parent.createDiv();
	const show = () => {
		minutes.setName(t(values.type === 'Movie' ? 'byHandMinutes' : 'byHandEpisodeMinutes'));
		episodes.settingEl.toggle(values.type === 'Series');
		rest.empty();
		renderAddForm(rest, plugin, values.type, async choices => {
			if (!values.title) throw new UserError(t('byHandNoTitle'));
			await plugin.addByHand({ ...values, episodes: values.type === 'Series' ? values.episodes : '' }, choices, image);
		}, onBack, onAdded);
	};
	show();
	first.controlEl.querySelector('input')?.focus();
}
