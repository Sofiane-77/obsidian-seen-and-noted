import type { View } from 'obsidian';

// What changes while a screen is out of sight is drawn once, when it comes back. Returns what to call at each change.
export function drawWhenShown(view: View, draw: () => void): () => void {
	let isDue = false;
	const catchUp = () => {
		if (!isDue || !view.containerEl.isShown()) return;
		isDue = false;
		draw();
	};
	// Each of them can bring a screen back. The last one also sees what Obsidian does not tell.
	const { workspace } = view.app;
	view.registerEvent(workspace.on('active-leaf-change', catchUp));
	view.registerEvent(workspace.on('layout-change', catchUp));
	view.registerEvent(workspace.on('resize', catchUp));
	const { IntersectionObserver } = view.containerEl.win as Window & typeof globalThis;
	const observer = new IntersectionObserver(catchUp);
	observer.observe(view.containerEl);
	view.register(() => observer.disconnect());
	return () => {
		isDue = true;
		catchUp();
	};
}
