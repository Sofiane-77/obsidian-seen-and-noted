import { describe, expect, it, vi } from 'vitest';
import { drawWhenShown } from '../src/modules/screen/ui/whenShown';

function screen() {
	const heard = new Map<string, () => void>();
	const closing: (() => void)[] = [];
	let isShown = true, seen: () => void = () => undefined, isWatched = false;
	class Observer {
		constructor(callback: () => void) { seen = callback; }
		observe(): void { isWatched = true; }
		disconnect(): void { isWatched = false; }
	}
	const view = {
		app: { workspace: { on: (name: string, callback: () => void) => heard.set(name, callback) } },
		containerEl: { isShown: () => isShown, win: { IntersectionObserver: Observer } },
		registerEvent: () => undefined,
		register: (callback: () => void) => closing.push(callback),
	};
	const draw = vi.fn();
	const change = drawWhenShown(view as never, draw);
	return {
		draw, change, heard, closing,
		isWatched: () => isWatched,
		hide: () => { isShown = false; },
		show: (by = 'active-leaf-change') => { isShown = true; if (by === 'seen') seen(); else heard.get(by)?.(); },
	};
}

describe('a screen out of sight', () => {
	it('draws at once what changes under the eyes', () => {
		const { draw, change } = screen();
		change();
		change();
		expect(draw).toHaveBeenCalledTimes(2);
	});

	it.each(['active-leaf-change', 'layout-change', 'resize', 'seen'])('draws once when it comes back (%s), never what it showed before', by => {
		const { draw, change, hide, show } = screen();
		hide();
		change();
		change();
		expect(draw).not.toHaveBeenCalled();
		show(by);
		show(by);
		expect(draw).toHaveBeenCalledTimes(1);
	});

	it('does not draw when nothing changed meanwhile', () => {
		const { draw, hide, show } = screen();
		hide();
		show();
		expect(draw).not.toHaveBeenCalled();
	});

	it('stops watching when the view closes', () => {
		const { closing, isWatched } = screen();
		expect(isWatched()).toBe(true);
		closing.forEach(close => close());
		expect(isWatched()).toBe(false);
	});
});
