import { ModuleModal } from '../../../core/modal';
import { Notice, Setting } from 'obsidian';
import type { Media } from '../domain/media';
import { allMoods, changedMoods, hasMood, isInMood, isOnlyLength, isUsualMood, matchesMoods, MOOD_CHANGES, MOOD_GENRES, moodGenreName, newMoodId, USUAL_MOODS, type Mood, type MoodChange } from '../domain/moods';
import { formatDuration, isFrench, moodName, t } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';

// Minutes. Negative: at least
const LENGTHS = [30, 60, 95, 105, 120, -120, -150];
const LONGEST = 30;
const lengthText = (minutes: number) => minutes > 0 ? t('lessThan', { time: formatDuration(minutes) }) : t('atLeast', { time: formatDuration(-minutes) });

export function describeMood({ genres, without, length }: Mood): string {
	const names = (list: string[]) => list.map(genre => moodGenreName(genre, isFrench())).join(', ');
	return [names(genres), without.length > 0 ? t('moodWithoutList', { names: names(without) }) : '', length === 0 ? '' : lengthText(length)].filter(Boolean).join(' · ');
}

// Which moods are offered, in which order and what each one means
export class MoodsModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly onDone: () => void = () => {}) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('moods'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
		this.onDone();
	}

	private save(moods: Mood[] | null): void {
		this.plugin.settings.moods = moods;
		void this.plugin.saveSettings();
	}

	private render(focus = ''): void {
		const { contentEl, plugin } = this;
		const { scrollTop } = this.modalEl;
		const moods = allMoods(plugin.settings.moods);
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('moodsHelp') });
		const edit = (mood: Mood, isNew: boolean) => new MoodModal(plugin, mood, isNew, moods, next => {
			this.save(next);
			this.render();
		}).open();
		moods.forEach((mood, i) => {
			const name = moodName(mood);
			const row = new Setting(contentEl).setClass('seen-and-noted-own-status').setName(name).setDesc(describeMood(mood));
			row.addExtraButton(button => {
				button.setIcon('arrow-up').setTooltip(t('moveUp', { title: name })).setDisabled(i === 0).onClick(() => {
					const next = [...moods];
					next.splice(i, 1);
					next.splice(i - 1, 0, mood);
					this.save(next);
					this.render(mood.id);
				});
				button.extraSettingsEl.dataset['up'] = mood.id;
			});
			row.addExtraButton(button => button.setIcon('pencil').setTooltip(t('moodEdit', { name })).onClick(() => edit(mood, false)));
			row.addToggle(toggle => {
				toggle.setValue(mood.isShown).onChange(isShown => {
					mood.isShown = isShown;
					this.save(moods);
				});
				toggle.toggleEl.setAttribute('aria-label', name);
			});
		});
		const line = new Setting(contentEl).setClass('seen-and-noted-own-status-add');
		if (plugin.settings.moods !== null) line.addButton(button => button.setButtonText(t('usualChoices')).onClick(() => {
			// The ones of the user are not ours to throw away
			const own = moods.filter(({ id }) => !isUsualMood(id));
			this.save(own.length > 0 ? [...allMoods(null), ...own] : null);
			this.render();
		}));
		line.addButton(button => button.setButtonText(t('moodAdd')).onClick(() => edit({ id: newMoodId(moods), name: '', genres: [], without: [], length: 0, isShown: true }, true)));
		this.modalEl.scrollTop = scrollTop;
		if (focus) contentEl.querySelector<HTMLElement>(`[data-up="${focus}"]`)?.focus();
	}
}

class MoodModal extends ModuleModal {
	private readonly mood: Mood;

	constructor(private readonly plugin: ScreenModule, private readonly before: Mood, private readonly isNew: boolean, private readonly moods: Mood[], private readonly onDone: (moods: Mood[]) => void) {
		super(plugin);
		this.mood = { ...before, genres: [...before.genres], without: [...before.without] };
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(this.isNew ? t('moodAdd') : t('moodEdit', { name: moodName(this.before) }));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin, mood, moods, before } = this;
		const isUsual = isUsualMood(mood.id);
		contentEl.empty();
		let save: HTMLButtonElement | null = null;
		const name = new Setting(contentEl).setName(t('moodName'));
		const all = plugin.library.all();
		const count = createEl('p', { cls: 'seen-and-noted-muted', attr: { role: 'status' } });
		const update = () => {
			const typed = mood.name.trim();
			const isTaken = typed !== '' && moods.some(other => other.id !== mood.id && (hasMood([typed], other) || moodName(other).toLowerCase() === typed.toLowerCase()));
			const isEmpty = mood.genres.length + mood.without.length === 0 && mood.length === 0;
			name.setDesc(isTaken ? t('moodTaken') : '');
			if (save) save.disabled = isTaken || isEmpty || (!isUsual && !typed);
			count.setText(isEmpty ? t('moodEmpty') : t('moodCount', { count: all.filter(media => matchesMoods([mood], media)).length }));
		};
		const submit = () => {
			if (save?.disabled) return;
			mood.name = mood.name.trim();
			// The notes that have the old word keep their mood
			if (!isUsual && before.name && before.name !== mood.name) mood.former = Array.from(new Set([...(mood.former ?? []), before.name]));
			this.onDone(this.isNew ? [...moods, mood] : moods.map(other => other.id === mood.id ? mood : other));
			this.close();
		};
		name.addText(text => {
			text.setValue(mood.name).setPlaceholder(isUsual ? moodName({ ...mood, name: '' }) : t('moodExample')).onChange(value => { mood.name = value; update(); });
			text.inputEl.maxLength = LONGEST;
			text.inputEl.setAttribute('aria-label', t('moodName'));
			text.inputEl.addEventListener('keydown', event => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				submit();
			});
		});
		this.renderGenres(t('moodWith'), t('moodWithHelp'), 'genres', 'without', update);
		this.renderGenres(t('moodWithout'), '', 'without', 'genres', update);
		new Setting(contentEl).setName(t('sort.runtime')).setDesc(t('moodLengthHelp')).addDropdown(dropdown => {
			dropdown.addOption('0', t('anyLength'));
			Array.from(new Set([...LENGTHS, ...(mood.length === 0 ? [] : [mood.length])])).forEach(minutes => { dropdown.addOption(String(minutes), lengthText(minutes)); });
			dropdown.setValue(String(mood.length)).onChange(value => { mood.length = Number(value); update(); });
		});
		contentEl.append(count);
		const line = buttonLine(contentEl);
		if (!this.isNew && !isUsual) line.addButton(button => button.setButtonText(t('moodRemove')).setClass('mod-warning').onClick(() => {
			this.onDone(moods.filter(({ id }) => id !== mood.id));
			this.close();
		}));
		if (isUsual) line.addButton(button => button.setButtonText(t('usualChoices')).onClick(() => {
			const usual = USUAL_MOODS.find(({ id }) => id === mood.id);
			if (usual) Object.assign(mood, { ...usual, genres: [...usual.genres], without: [...usual.without], isShown: mood.isShown });
			this.render();
		}));
		line.addButton(button => {
			button.setButtonText(t('ownStatusSave')).setCta().onClick(submit);
			save = button.buttonEl;
		});
		update();
	}

	private renderGenres(title: string, help: string, part: 'genres' | 'without', other: 'genres' | 'without', update: () => void): void {
		const { contentEl, mood } = this;
		const setting = new Setting(contentEl).setClass('seen-and-noted-mood-genres').setName(title).setDesc(help);
		const chips = setting.settingEl.createDiv({ cls: 'seen-and-noted-chips', attr: { 'data-part': part } });
		const french = isFrench();
		for (const { genre, name } of MOOD_GENRES.map(genre => ({ genre, name: moodGenreName(genre, french) })).sort((a, b) => a.name.localeCompare(b.name))) {
			const chip = chips.createEl('button', { text: name, attr: { type: 'button', 'data-genre': genre } });
			const paint = (element: HTMLElement, isOn: boolean) => {
				element.toggleClass('is-active', isOn);
				element.setAttribute('aria-pressed', String(isOn));
			};
			paint(chip, mood[part].includes(genre));
			chip.addEventListener('click', () => {
				const isOn = !mood[part].includes(genre);
				mood[part] = isOn ? [...mood[part], genre] : mood[part].filter(one => one !== genre);
				// Wanted and left out at once would match nothing
				if (isOn && mood[other].includes(genre)) {
					mood[other] = mood[other].filter(one => one !== genre);
					const twin = contentEl.querySelector<HTMLElement>(`[data-part="${other}"] [data-genre="${genre}"]`);
					if (twin) paint(twin, false);
				}
				paint(chip, isOn);
				update();
			});
		}
	}
}

// The names of the genres come from TMDB: without a connection, the answer takes a while
async function keyAfterWait(plugin: ScreenModule, contentEl: HTMLElement): Promise<(name: string) => string> {
	const loading = contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('loading'), attr: { role: 'status' } });
	const keyOf = await plugin.suggestions.genreKey();
	loading.remove();
	return keyOf;
}

// A title is not always what its genres say
export class TitleMoodsModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly media: Media) {
		super(plugin);
	}

	async onOpen(): Promise<void> {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('moodsOf', { title: this.media.title }));
		const { contentEl, plugin, media } = this;
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('moodsOfHelp') });
		const keyOf = await keyAfterWait(plugin, contentEl);
		const moods = allMoods(plugin.settings.moods).filter(mood => !isOnlyLength(mood));
		const deduced = () => moods.filter(mood => isInMood({ ...mood, length: 0 }, { ...media, moods: null }, keyOf));
		let chosen = new Set((media.moods ? moods.filter(mood => hasMood(media.moods ?? [], mood)) : deduced()).map(({ id }) => id));
		const chips = contentEl.createDiv({ cls: 'seen-and-noted-chips' });
		const buttons = moods.map(mood => {
			const chip = chips.createEl('button', { text: moodName(mood), attr: { type: 'button' } });
			chip.addEventListener('click', () => {
				if (!chosen.delete(mood.id)) chosen.add(mood.id);
				paint();
			});
			return { chip, id: mood.id };
		});
		const paint = () => buttons.forEach(({ chip, id }) => {
			chip.toggleClass('is-active', chosen.has(id));
			chip.setAttribute('aria-pressed', String(chosen.has(id)));
		});
		paint();
		const line = buttonLine(contentEl);
		const usual = () => new Set(deduced().map(({ id }) => id));
		line.addButton(button => button.setButtonText(t('moodsDeduced')).onClick(() => {
			chosen = usual();
			paint();
		}));
		line.addButton(button => button.setButtonText(t('ownStatusSave')).setCta().onClick(async () => {
			button.setDisabled(true);
			const isDone = await plugin.run(() => plugin.titles.setMoods(media, changedMoods(media, moods, chosen, 'replace', keyOf)));
			if (isDone) this.close();
			else button.setDisabled(false);
		}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

// Several titles at once, from the selection of the library
export class ManyMoodsModal extends ModuleModal {
	private readonly chosen = new Set<string>();
	private how: MoodChange = 'add';

	constructor(private readonly plugin: ScreenModule, private readonly items: Media[]) {
		super(plugin);
	}

	async onOpen(): Promise<void> {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('moodsMany'));
		const { contentEl, plugin, items, chosen } = this;
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: `${t('selected', { count: items.length })}. ${t('moodsManyHelp')}` });
		const keyOf = await keyAfterWait(plugin, contentEl);
		const moods = allMoods(plugin.settings.moods).filter(mood => !isOnlyLength(mood));
		let apply: HTMLButtonElement | null = null;
		const update = () => {
			chips.toggle(this.how !== 'usual');
			if (apply) apply.disabled = this.how !== 'usual' && chosen.size === 0;
		};
		new Setting(contentEl).setName(t('moodsManyHow')).addDropdown(dropdown => {
			MOOD_CHANGES.forEach(how => { dropdown.addOption(how, t(`moodsMany.${how}`)); });
			dropdown.setValue(this.how).onChange(value => { this.how = value as MoodChange; update(); });
		});
		const chips = contentEl.createDiv({ cls: 'seen-and-noted-chips' });
		for (const mood of moods) {
			const chip = chips.createEl('button', { text: moodName(mood), attr: { type: 'button', 'aria-pressed': 'false' } });
			chip.addEventListener('click', () => {
				if (!chosen.delete(mood.id)) chosen.add(mood.id);
				chip.toggleClass('is-active', chosen.has(mood.id));
				chip.setAttribute('aria-pressed', String(chosen.has(mood.id)));
				update();
			});
		}
		buttonLine(contentEl).addButton(button => {
			button.setButtonText(t('fieldApply')).setCta().onClick(() => {
				this.close();
				const moodsFor = (media: Media) => changedMoods(media, moods, chosen, this.how, keyOf);
				const changed = items.filter(media => JSON.stringify(moodsFor(media)) !== JSON.stringify(media.moods));
				if (changed.length === 0) return void new Notice(t('moodsManySame'));
				void plugin.bulkRunner.changeMany(changed, count => `${t('count', { count })} · ${t('change.moods')}`, media => plugin.titles.setMoods(media, moodsFor(media)));
			});
			apply = button.buttonEl;
		});
		update();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
