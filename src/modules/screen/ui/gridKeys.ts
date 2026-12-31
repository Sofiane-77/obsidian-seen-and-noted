// The arrows go from one poster to the next, also up and down. Null: there is nothing that way.
export function moveInGrid(grid: HTMLElement, key: string, draw: (place: Element) => void): HTMLElement | null {
	const places = Array.from(grid.querySelectorAll<HTMLElement>('.seen-and-noted-place'));
	const current = places.findIndex(place => place.contains(grid.doc.activeElement));
	const next = places[current < 0 ? 0 : targetOf(places, current, key)];
	if (!next) return null;
	draw(next);
	const card = next.querySelector<HTMLElement>('[data-path]');
	if (!card) return null;
	card.focus({ preventScroll: true });
	card.scrollIntoView({ block: 'nearest' });
	return card;
}

export const GRID_KEYS: readonly string[] = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];

export function targetOf(places: HTMLElement[], current: number, key: string): number {
	switch (key) {
		case 'ArrowRight': return Math.min(current + 1, places.length - 1);
		case 'ArrowLeft': return Math.max(current - 1, 0);
		case 'Home': return 0;
		case 'End': return places.length - 1;
	}
	const step = key === 'ArrowDown' ? 1 : -1;
	const { top, left } = places[current]?.getBoundingClientRect() ?? { top: 0, left: 0 };
	let row: number | null = null;
	let best = -1;
	let nearest = Infinity;
	for (let i = current + step; i >= 0 && i < places.length; i += step) {
		const box = places[i]?.getBoundingClientRect();
		if (!box || Math.abs(box.top - top) < 2) continue;
		row ??= box.top;
		// Only the first row met
		if (Math.abs(box.top - row) >= 2) break;
		const distance = Math.abs(box.left - left);
		if (distance < nearest) [nearest, best] = [distance, i];
	}
	return best;
}
