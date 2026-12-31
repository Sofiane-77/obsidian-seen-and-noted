import type { SheetBlock } from '../domain/order';
import { t } from '../i18n';

// Fewer parts are within reach without it
const FEWEST = 3;
const SMALLEST = 12;

// A line of words that stays at the top of the sheet: one tap goes to a part. Only what has something to show is there.
export class Shortcuts {
	private readonly element: HTMLElement;
	private readonly observer: MutationObserver;
	private frame = 0;
	private names: SheetBlock[] = [];
	// The part that was asked for, until the user moves: the end of the page cannot come to the top
	private wanted: SheetBlock | null = null;

	constructor(private readonly page: HTMLElement, private readonly blocks: Record<SheetBlock, HTMLElement>, before: HTMLElement, private readonly bar: HTMLElement | null) {
		this.element = createDiv({ cls: 'seen-and-noted-shortcuts' });
		before.before(this.element);
		this.observer = new MutationObserver(() => this.plan());
		this.observer.observe(page, { childList: true, subtree: true });
		for (const name of ['wheel', 'touchstart', 'keydown'] as const) page.addEventListener(name, this.release, { passive: true });
		this.plan();
	}

	stop(): void {
		this.observer.disconnect();
		this.page.win.cancelAnimationFrame(this.frame);
		for (const name of ['wheel', 'touchstart', 'keydown'] as const) this.page.removeEventListener(name, this.release);
	}

	private readonly release = () => { this.wanted = null; };

	private plan(): void {
		this.page.win.cancelAnimationFrame(this.frame);
		this.frame = this.page.win.requestAnimationFrame(() => this.render());
	}

	private render(): void {
		// Right under the title: the page does not always start at the top of the window,
		// and the padding of the page counts in the place of what sticks.
		if (this.bar) this.element.style.top = `${Math.round(this.bar.getBoundingClientRect().bottom - this.page.getBoundingClientRect().top - this.padding())}px`;
		const names = (Object.keys(this.blocks) as SheetBlock[]).filter(name => this.blocks[name].offsetHeight > SMALLEST);
		const shown = names.length < FEWEST ? [] : names;
		if (shown.join() !== this.names.join()) {
			this.names = shown;
			const focused = this.element.contains(this.element.doc.activeElement) ? (this.element.doc.activeElement as HTMLElement).dataset['to'] : undefined;
			this.element.empty();
			for (const name of shown) {
				const button = this.element.createEl('button', { text: t(`shortcut.${name}`), attr: { type: 'button', 'data-to': name } });
				button.addEventListener('click', () => this.goTo(name));
				if (name === focused) button.focus({ preventScroll: true });
			}
		}
		this.follow();
	}

	private goTo(name: SheetBlock): void {
		const { page } = this;
		this.wanted = name;
		const isCalm = page.win.matchMedia('(prefers-reduced-motion: reduce)').matches;
		page.scrollTo({ top: page.scrollTop + this.blocks[name].getBoundingClientRect().top - this.line(), behavior: isCalm ? 'auto' : 'smooth' });
		this.follow();
	}

	private padding(): number {
		return parseFloat(getComputedStyle(this.page).paddingTop) || 0;
	}

	// Where a part starts to be the one being read
	private line(): number {
		return this.page.getBoundingClientRect().top + this.padding() + parseFloat(getComputedStyle(this.element).top || '0') + this.element.offsetHeight;
	}

	// Says which part is on screen
	follow(): void {
		if (this.names.length === 0) return;
		const line = this.line() + 16;
		const current = this.wanted ?? this.names.filter(name => this.blocks[name].getBoundingClientRect().top <= line).pop();
		for (const button of Array.from(this.element.children) as HTMLElement[]) {
			const isCurrent = button.dataset['to'] === current;
			if (button.hasClass('is-active') === isCurrent) continue;
			button.toggleClass('is-active', isCurrent);
			if (!isCurrent) { button.removeAttribute('aria-current'); continue; }
			button.setAttribute('aria-current', 'true');
			this.element.scrollLeft = button.offsetLeft - (this.element.clientWidth - button.offsetWidth) / 2;
		}
	}
}
