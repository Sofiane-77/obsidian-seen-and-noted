// A library can have thousands of titles. Obsidian copies all that is on the page each time its window
// loses the focus, so only what is near the screen is drawn: the rest are empty places of the same height.
export class NearbyPlaces {
	private readonly drawings = new Map<Element, () => void>();
	private observer: IntersectionObserver | null = null;

	constructor(private readonly grid: HTMLElement) {}

	add(parent: Node, draw: (place: HTMLElement) => void): void {
		const place = parent.createDiv({ cls: 'seen-and-noted-place' });
		this.drawings.set(place, () => draw(place));
	}

	// The same titles in the same places: only what is drawn is drawn again
	redraw(draws: ((place: HTMLElement) => void)[]): void {
		[...this.drawings.keys()].forEach((element, i) => {
			const place = element as HTMLElement;
			const draw = draws[i];
			if (!draw) return;
			this.drawings.set(place, () => draw(place));
			if (!place.hasChildNodes()) return;
			place.empty();
			draw(place);
		});
	}

	// Once the places are on the page
	start(): void {
		const root = scrollerOf(this.grid);
		// At once for what is on the screen: nothing blinks when a title changes
		if (root && this.grid.isShown()) {
			const { top, bottom, height } = root.getBoundingClientRect();
			const near = [...this.drawings.keys()].filter(place => {
				const box = place.getBoundingClientRect();
				return box.bottom >= top - height && box.top <= bottom + height;
			});
			for (const place of near) this.fill(place);
			if (near[0]) this.keepHeight(near[0].getBoundingClientRect().height);
		}
		// The window of the page: it can be another one than the main one
		const { IntersectionObserver } = this.grid.win as Window & typeof globalThis;
		this.observer = new IntersectionObserver(entries => {
			for (const { target, isIntersecting, boundingClientRect } of entries) {
				if (isIntersecting) this.fill(target);
				else if (target.hasChildNodes() && !target.contains(target.doc.activeElement)) {
					this.keepHeight(boundingClientRect.height);
					target.empty();
				}
			}
		}, { root, rootMargin: '100% 0px' });
		for (const place of this.drawings.keys()) this.observer.observe(place);
	}

	// For the keyboard: a title can only be reached once it is drawn
	draw(place: Element): void {
		this.fill(place);
	}

	stop(): void {
		this.observer?.disconnect();
	}

	private fill(place: Element): void {
		if (!place.hasChildNodes()) this.drawings.get(place)?.();
	}

	private keepHeight(height: number): void {
		if (height > 0) this.grid.style.setProperty('--seen-and-noted-place-height', `${Math.round(height)}px`);
	}
}

function scrollerOf(element: HTMLElement): HTMLElement | null {
	for (let parent = element.parentElement; parent; parent = parent.parentElement) {
		if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
	}
	return null;
}
