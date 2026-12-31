import { Setting } from 'obsidian';
import { draw } from '../../domain/favorite';
import type { Media } from '../../domain/media';
import { t } from '../../i18n';
import type SeenAndNotedPlugin from '../../../../main';
import type { GameChoice } from '../../settings';
import { buttonLine } from '../components';
import { renderDuelSide } from '../duelModal';
import { GameModal } from './gameModal';

// More would not be readable
const SLICES = 12;
const TURNS = 5;
const DURATION = 4200;
// Time to see where it stopped
const PAUSE = 1000;
const RADIUS = 96;
const COLORS = ['#e76f51', '#f4a261', '#e9c46a', '#8ab17d', '#2a9d8f', '#6d8fc7'];
const SVG = 'http://www.w3.org/2000/svg';

// Every title has the same chance: the title is drawn first, then a wheel is made around it.
export class WheelModal extends GameModal {
	protected readonly game = 'wheel';
	protected readonly sizes = [];
	protected readonly hasLibrary = true;
	protected readonly hasConditions = true;
	protected readonly hasIdeas = true;
	protected readonly least = 1;
	protected readonly firstSource = 'watchlist';
	private hasPosters = this.choice.posters ?? true;
	private titles: Media[] = [];
	private last: string | null = null;
	private timer = 0;
	// “Not tonight”: until the window is closed
	private readonly away = new Set<string>();

	// With titles, it turns at once
	constructor(plugin: SeenAndNotedPlugin, private given: Media[] = []) {
		super(plugin);
	}

	protected async renderStart(): Promise<void> {
		const titles = this.given;
		this.given = [];
		if (titles.length > 0) this.begin(titles);
		else await super.renderStart();
	}

	protected isUsable({ path }: Media): boolean {
		return !this.away.has(path);
	}

	protected renderOptions(parent: HTMLElement): void {
		new Setting(parent).setName(t('wheelPosters')).addToggle(toggle => toggle.setValue(this.hasPosters).onChange(value => { this.hasPosters = value; }));
	}

	protected saveOptions(choice: GameChoice): void {
		choice.posters = this.hasPosters;
	}

	protected begin(titles: Media[]): void {
		this.titles = titles;
		this.last = null;
		this.spin();
	}

	onClose(): void {
		window.clearTimeout(this.timer);
		super.onClose();
	}

	private spin(): void {
		const { contentEl } = this;
		window.clearTimeout(this.timer);
		contentEl.empty();
		// Never the same twice in a row
		const [picked, ...others] = draw(this.titles.length > 1 ? this.titles.filter(({ path }) => path !== this.last) : this.titles, this.titles.length);
		if (!picked) return;
		this.last = picked.path;
		if (contentEl.win.matchMedia('(prefers-reduced-motion: reduce)').matches) return this.renderResult(picked);
		const slices = draw([picked, ...others.slice(0, SLICES - 1)], SLICES);
		const holder = contentEl.createDiv({ cls: 'seen-and-noted-wheel' });
		const wheel = this.drawWheel(slices);
		holder.append(wheel);
		const arrow = holder.createDiv({ cls: 'seen-and-noted-wheel-arrow' });
		const title = contentEl.createEl('p', { cls: 'seen-and-noted-game-title seen-and-noted-wheel-title', attr: { 'aria-hidden': 'true' } });
		if (this.titles.length > SLICES) contentEl.createEl('p', { cls: 'seen-and-noted-muted seen-and-noted-game-line', text: t('wheelAmong', { shown: slices.length, total: this.titles.length }) });
		new Setting(contentEl).addButton(button => {
			button.setButtonText(t('wheelSkip')).onClick(() => {
				window.clearTimeout(this.timer);
				this.renderResult(picked);
			});
			button.buttonEl.focus();
		});

		const angle = 360 / slices.length;
		// Stops somewhere in the slice, not always in its middle
		const end = TURNS * 360 - (slices.indexOf(picked) + 0.15 + Math.random() * 0.7) * angle;
		wheel.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${end}deg)` }], { duration: DURATION, easing: 'cubic-bezier(0.12, 0.7, 0.1, 1)', fill: 'forwards' });

		// The title under the arrow, and a small knock at each new slice
		let shown = -1;
		const follow = () => {
			if (!wheel.isConnected) return;
			const { a, b } = new DOMMatrix(getComputedStyle(wheel).transform);
			const turn = (360 - Math.atan2(b, a) * 180 / Math.PI) % 360;
			const slice = Math.floor(turn / angle) % slices.length;
			if (slice !== shown) {
				if (shown >= 0) arrow.animate([{ transform: 'rotate(-18deg)' }, { transform: 'rotate(0deg)' }], { duration: 140, easing: 'ease-out' });
				shown = slice;
				title.setText(slices[slice]?.title ?? '');
			}
			window.requestAnimationFrame(follow);
		};
		follow();
		this.timer = window.setTimeout(() => {
			wheel.addClass('is-stopped');
			wheel.children[slices.indexOf(picked)]?.addClass('is-winner');
			this.timer = window.setTimeout(() => this.renderResult(picked), PAUSE);
		}, DURATION);
	}

	// The first slice starts at the top, under the arrow. A poster has nearly the shape of a slice.
	private drawWheel(slices: Media[]): SVGElement {
		const create = (name: string, attributes: Record<string, string>, parent?: Element) => {
			const element = activeDocument.createElementNS(SVG, name);
			for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
			parent?.append(element);
			return element;
		};
		const wheel = create('svg', { viewBox: '-100 -100 200 200', 'aria-hidden': 'true' });
		const isWhole = slices.length === 1;
		const half = Math.PI / slices.length;
		const x = (RADIUS * Math.sin(half)).toFixed(2);
		const y = (-RADIUS * Math.cos(half)).toFixed(2);
		const width = isWhole ? 2 * RADIUS : Math.max(RADIUS * 2 / 3, 2 * RADIUS * Math.sin(half));
		slices.forEach((media, i) => {
			// Each slice is drawn upright, then turned to its place
			const degrees = (i + 0.5) * 360 / slices.length;
			const slice = create('g', { transform: `rotate(${degrees})` }, wheel);
			const shape = (parent: Element, attributes: Record<string, string> = {}) => isWhole
				? create('circle', { r: String(RADIUS), ...attributes }, parent)
				: create('path', { d: `M0 0 L-${x} ${y} A${RADIUS} ${RADIUS} 0 0 1 ${x} ${y} Z`, ...attributes }, parent);
			// The last one never has the colour of the first, next to it
			shape(slice, { fill: COLORS[i === slices.length - 1 && i % COLORS.length === 0 && i > 0 ? 3 : i % COLORS.length] ?? '' });
			const write = () => {
				const text = create('text', { x: '92', y: '0', 'text-anchor': 'end', 'dominant-baseline': 'middle', transform: 'rotate(-90)' }, slice);
				text.textContent = media.title.length > 18 ? `${media.title.slice(0, 17).trimEnd()}…` : media.title;
			};
			const poster = this.hasPosters ? this.plugin.posters.source(media, 'w342') : null;
			if (!poster) write();
			else {
				const id = `seen-and-noted-slice-${i}`;
				shape(create('clipPath', { id }, slice));
				const image = create('image', { href: poster, x: String(-width / 2), y: String(-RADIUS), width: String(width), height: String(isWhole ? 2 * RADIUS : RADIUS), preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#${id})` }, slice);
				image.addEventListener('error', () => { image.remove(); write(); }, { once: true });
			}
			shape(slice, { class: 'seen-and-noted-wheel-edge' });
		});
		create('circle', { r: String(RADIUS), class: 'seen-and-noted-wheel-rim' }, wheel);
		create('circle', { r: '9', class: 'seen-and-noted-wheel-hub' }, wheel);
		return wheel;
	}

	private renderResult(media: Media): void {
		const { contentEl, plugin } = this;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('wheelResult', { title: media.title }), attr: { role: 'status' } });
		renderDuelSide(contentEl.createDiv({ cls: 'seen-and-noted-duel is-alone' }), plugin, media, () => this.openSheet(media));
		this.renderFacts(contentEl, media);
		const actions = buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('changeTitles')).onClick(() => this.playAgain()))
			.addButton(button => button.setButtonText(t('openSheet')).onClick(() => this.openSheet(media)));
		// The last one can only be taken, or changed for other titles
		if (this.titles.length > 1) {
			actions.addButton(button => button.setButtonText(t('notTonight')).setTooltip(t('notTonightHelp')).onClick(() => {
				this.away.add(media.path);
				this.titles = this.titles.filter(({ path }) => path !== media.path);
				this.spin();
			}));
		}
		actions.addButton(button => {
				button.setButtonText(t('wheelAgain')).setCta().onClick(() => this.spin());
				button.buttonEl.focus();
			});
	}
}
