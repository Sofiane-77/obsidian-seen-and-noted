import { swipeStep } from '../domain/swipe';

// The edges belong to the phone: "back" starts there
const EDGE = 24;

// Something there already moves sideways or takes the finger
function isTaken(target: Element | null, page: HTMLElement): boolean {
	if (target?.closest('input, textarea, [contenteditable], [draggable="true"]')) return true;
	for (let element = target; element && element !== page; element = element.parentElement) {
		if (element.scrollWidth > element.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(element).overflowX)) return true;
	}
	return false;
}

export function onSwipe(page: HTMLElement, onTurn: (step: -1 | 1) => void): void {
	// The side panels of Obsidian stay where they are
	page.dataset['ignoreSwipe'] = 'true';
	let start: { x: number; y: number; at: number } | null = null;
	page.addEventListener('touchstart', event => {
		const [touch] = Array.from(event.touches);
		const { innerWidth } = page.win;
		start = touch && event.touches.length === 1 && touch.clientX > EDGE && touch.clientX < innerWidth - EDGE && !isTaken(event.target as Element | null, page)
			? { x: touch.clientX, y: touch.clientY, at: event.timeStamp } : null;
	}, { passive: true });
	page.addEventListener('touchend', event => {
		const [touch] = Array.from(event.changedTouches);
		const from = start;
		start = null;
		// A text being selected is not a page being turned
		if (!touch || !from || page.win.getSelection()?.toString()) return;
		const step = swipeStep({ dx: touch.clientX - from.x, dy: touch.clientY - from.y, time: event.timeStamp - from.at });
		if (step) onTurn(step);
	}, { passive: true });
	page.addEventListener('touchcancel', () => { start = null; }, { passive: true });
}
