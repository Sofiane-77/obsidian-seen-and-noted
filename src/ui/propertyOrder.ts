import { setIcon } from 'obsidian';
import { move } from '../domain/order';
import { withMoved } from '../domain/propertyMap';
import { t } from '../i18n';
import { iconButton } from './components';

const EDGE = 40;

// One line per property, to drag by its handle with a mouse or a finger, or to move with the arrows
export function renderPropertyOrder(parent: HTMLElement, order: string[], isShown: (name: string) => boolean, label: (name: string) => string, onChange: (order: string[]) => void): void {
	const list = parent.createDiv({ cls: 'seen-and-noted-moves' });
	const rows = () => Array.from(list.children) as HTMLElement[];
	const names = () => rows().map(row => row.dataset['name'] ?? '');
	const updateArrows = () => rows().forEach((row, i, all) => {
		const [up, down] = Array.from(row.querySelectorAll('button'));
		if (up) up.disabled = i === 0;
		if (down) down.disabled = i === all.length - 1;
	});
	const save = () => {
		order = withMoved(order, names());
		updateArrows();
		onChange(order);
	};
	for (const name of order.filter(isShown)) {
		const row = list.createDiv({ cls: 'seen-and-noted-move', attr: { 'data-name': name } });
		const handle = row.createSpan({ cls: 'seen-and-noted-move-handle' });
		setIcon(handle, 'grip-vertical');
		row.createSpan({ cls: 'seen-and-noted-move-name', text: label(name) });
		for (const step of [-1, 1] as const) {
			const button = iconButton(row, step < 0 ? 'arrow-up' : 'arrow-down', t(step < 0 ? 'moveUp' : 'moveDown', { title: label(name) }), () => {
				const wanted = move(names(), name, step, () => true);
				const other = rows()[wanted.indexOf(name)];
				if (!other || other === row) return;
				// The row that was pressed stays where the keyboard is
				if (step < 0) row.after(other);
				else row.before(other);
				save();
				(button.disabled ? row.querySelector<HTMLElement>('button:not(:disabled)') : button)?.focus();
			});
		}
		handle.addEventListener('pointerdown', event => startDrag(event, row, list, save));
	}
	updateArrows();
}

function startDrag(event: PointerEvent, row: HTMLElement, list: HTMLElement, onDone: () => void): void {
	if (event.button !== 0) return;
	event.preventDefault();
	const { doc } = row;
	const before = Array.from(list.children);
	const scroller = row.closest<HTMLElement>('.modal') ?? list;
	row.addClass('is-moving');
	const onMove = (moved: PointerEvent) => {
		if (moved.pointerId !== event.pointerId) return;
		// The others go around the dragged one: a finger would lose a row taken out of the page
		for (let next = row.nextElementSibling; next && moved.clientY > middle(next); next = row.nextElementSibling) row.before(next);
		for (let previous = row.previousElementSibling; previous && moved.clientY < middle(previous); previous = row.previousElementSibling) row.after(previous);
		const { top, bottom } = scroller.getBoundingClientRect();
		if (moved.clientY < top + EDGE) scroller.scrollTop -= EDGE / 4;
		else if (moved.clientY > bottom - EDGE) scroller.scrollTop += EDGE / 4;
	};
	const stop = (ended: PointerEvent) => {
		if (ended.pointerId !== event.pointerId) return;
		doc.removeEventListener('pointermove', onMove);
		doc.removeEventListener('pointerup', stop);
		doc.removeEventListener('pointercancel', stop);
		row.removeClass('is-moving');
		if (Array.from(list.children).some((child, i) => child !== before[i])) onDone();
	};
	doc.addEventListener('pointermove', onMove);
	doc.addEventListener('pointerup', stop);
	doc.addEventListener('pointercancel', stop);
}

const middle = (element: Element) => {
	const { top, height } = element.getBoundingClientRect();
	return top + height / 2;
};
