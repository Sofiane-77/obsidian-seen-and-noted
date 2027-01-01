// A library can have thousands of titles. Obsidian copies all that is on the page each time its window
// loses the focus, so only what is near the screen is drawn: the rest are empty places of the same height.
export type Draw = (place: HTMLElement) => void;

// How many are laid at once: a few screens first, then enough to be done fast without holding the hand back
const FIRST = 150, NEXT = 250;

export class NearbyPlaces {
	private places: HTMLElement[] = [];
	private readonly drawings = new Map<Element, () => void>();
	private observer: IntersectionObserver | null = null;
	// Headings and titles that are not on the page yet
	private waiting: (HTMLElement | Draw)[] = [];
	private timer: number | null = null;

	constructor(private readonly grid: HTMLElement) {}

	add(parent: Node, draw: Draw): HTMLElement {
		const place = parent.createDiv({ cls: 'seen-and-noted-place' });
		this.places.push(place);
		this.drawings.set(place, () => draw(place));
		return place;
	}

	// The whole grid, in order: headings and titles. The places already there are kept, as making thousands
	// of them again is what takes time. isWhole: a scroll position is to be found again, nothing can wait.
	lay(entries: (HTMLElement | Draw)[], isWhole: boolean): void {
		this.stop();
		const kept = this.places.splice(0);
		this.drawings.clear();
		for (const child of Array.from(this.grid.children)) if (!child.classList.contains('seen-and-noted-place')) child.remove();
		// From the end: each time one leaves from the middle, all those after it are looked at again
		for (const place of kept.splice(entries.filter(entry => typeof entry === 'function').length).reverse()) place.remove();
		let next = 0;
		for (let used = 0; used < kept.length; next++) {
			const entry = entries[next];
			const place = kept[used];
			if (entry === undefined || !place) break;
			if (typeof entry !== 'function') {
				this.grid.insertBefore(entry, place);
				continue;
			}
			if (place.hasChildNodes()) place.empty();
			this.places.push(place);
			this.drawings.set(place, () => entry(place));
			used++;
		}
		this.waiting = entries.slice(next);
		this.append(isWhole ? Infinity : FIRST);
		this.start();
	}

	// Once the places are on the page
	start(): void {
		this.observer?.disconnect();
		const root = scrollerOf(this.grid);
		// At once for what is on the screen: nothing blinks when a title changes
		if (root && this.grid.isShown()) {
			const near = this.near(root);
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
		for (const place of this.places) this.observer.observe(place);
		this.layLater();
	}

	// For the keyboard: a title can only be reached once it is drawn
	draw(place: Element): void {
		this.fill(place);
	}

	// And the last one once it is laid
	flush(): void {
		this.observe(this.append(Infinity));
	}

	stop(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		this.waiting = [];
		this.observer?.disconnect();
	}

	private layLater(): void {
		if (this.timer !== null || this.waiting.length === 0) return;
		// Between two packets, the screen is painted and what was typed or touched is heard
		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.observe(this.append(NEXT));
			this.layLater();
		}, 0);
	}

	private append(count: number): HTMLElement[] {
		const packet = this.waiting.splice(0, count);
		if (packet.length === 0) return [];
		const fragment = createFragment();
		const added: HTMLElement[] = [];
		for (const entry of packet) {
			if (typeof entry === 'function') added.push(this.add(fragment, entry));
			else fragment.append(entry);
		}
		this.grid.append(fragment);
		return added;
	}

	private observe(places: HTMLElement[]): void {
		for (const place of places) this.observer?.observe(place);
	}

	// The places are in the order of the page: the first one near the screen is found without measuring them all
	private near(root: HTMLElement): HTMLElement[] {
		const { top, bottom, height } = root.getBoundingClientRect();
		let low = 0, high = this.places.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if ((this.places[middle]?.getBoundingClientRect().bottom ?? 0) < top - height) low = middle + 1;
			else high = middle;
		}
		const near: HTMLElement[] = [];
		for (let i = low; i < this.places.length; i++) {
			const place = this.places[i];
			if (!place || place.getBoundingClientRect().top > bottom + height) break;
			near.push(place);
		}
		return near;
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
