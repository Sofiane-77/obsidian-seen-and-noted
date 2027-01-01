import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NearbyPlaces, type Draw } from '../src/modules/screen/ui/nearby';

// Enough of the page for the grid: elements in an order, of which some are places
class Node {
	children: Node[] = [];
	parent: Node | null = null;
	constructor(readonly name = '') {}

	readonly classList = { contains: (cls: string) => this.name.startsWith(cls) };
	append(...nodes: Node[]): void {
		for (const node of nodes) for (const child of node.name === 'fragment' ? [...node.children] : [node]) this.insertBefore(child, null);
	}

	insertBefore(node: Node, next: Node | null): void {
		node.remove();
		node.parent = this;
		this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
	}

	remove(): void {
		if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
		this.parent = null;
	}

	createDiv({ cls }: { cls: string }): Node {
		const child = new Node(cls);
		this.append(child);
		return child;
	}

	hasChildNodes(): boolean { return this.children.length > 0; }
	empty(): void { this.children = []; }
	isShown(): boolean { return false; }
	contains(): boolean { return false; }
	readonly parentElement = null;
}

let observed: Node[] = [];
class Observer {
	observe(node: Node): void { observed.push(node); }
	disconnect(): void { observed = []; }
}

describe('the places of the grid', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('window', globalThis);
		vi.stubGlobal('createFragment', () => new Node('fragment'));
		observed = [];
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	function grid() {
		const element = Object.assign(new Node(), { win: { IntersectionObserver: Observer } });
		const places = new NearbyPlaces(element as unknown as HTMLElement);
		const titles = (names: string[]): Draw[] => names.map(name => (place: HTMLElement) => (place as unknown as Node).append(new Node(name)));
		const heading = (name: string) => new Node(`heading ${name}`) as unknown as HTMLElement;
		const shown = () => element.children.map(child => child.classList.contains('heading') ? `[${child.name.slice(8)}]` : child.children[0]?.name ?? '-');
		const drawAll = () => { for (const place of observed) places.draw(place as unknown as Element); };
		return { element, places, titles, heading, shown, drawAll };
	}
	const many = (count: number) => Array.from({ length: count }, (_, i) => `t${i}`);

	it('keeps the places already there when the titles change order', () => {
		const { element, places, titles, shown, drawAll } = grid();
		places.lay(titles(['a', 'b', 'c']), false);
		drawAll();
		const before = [...element.children];
		places.lay(titles(['c', 'a', 'b']), false);
		expect(element.children).toEqual(before);
		expect(element.children.every((place, i) => place === before[i])).toBe(true);
		drawAll();
		expect(shown()).toEqual(['c', 'a', 'b']);
	});

	it('has one place for each title, with the headings between them', () => {
		const { places, titles, heading, shown, drawAll } = grid();
		const [a, b, c, d] = titles(['a', 'b', 'c', 'd']) as [Draw, Draw, Draw, Draw];
		places.lay([heading('one'), a, b, heading('two'), c], false);
		drawAll();
		expect(shown()).toEqual(['[one]', 'a', 'b', '[two]', 'c']);
		places.lay([heading('new'), b, heading('other'), c, d, a], false);
		drawAll();
		expect(shown()).toEqual(['[new]', 'b', '[other]', 'c', 'd', 'a']);
		places.lay([d], false);
		drawAll();
		expect(shown()).toEqual(['d']);
	});

	it('lays a large library a packet at a time, to the last title', () => {
		const { element, places, titles } = grid();
		places.lay(titles(many(1000)), false);
		expect(element.children).toHaveLength(150);
		expect(observed).toHaveLength(150);
		vi.runAllTimers();
		expect(element.children).toHaveLength(1000);
		expect(observed).toHaveLength(1000);
	});

	it('lays everything at once for who needs the end: the keyboard or a scroll position to find again', () => {
		const asked = grid();
		asked.places.lay(asked.titles(many(1000)), true);
		expect(asked.element.children).toHaveLength(1000);
		const keyboard = grid();
		keyboard.places.lay(keyboard.titles(many(1000)), false);
		keyboard.places.flush();
		expect(keyboard.element.children).toHaveLength(1000);
		vi.runAllTimers();
		expect(keyboard.element.children).toHaveLength(1000);
	});

	it('drops what was still to be laid', () => {
		const { element, places, titles, shown, drawAll } = grid();
		places.lay(titles(many(1000)), false);
		places.lay(titles(['only']), false);
		vi.runAllTimers();
		drawAll();
		expect(element.children).toHaveLength(1);
		expect(shown()).toEqual(['only']);
		places.lay(titles(many(1000)), false);
		places.stop();
		const laid = element.children.length;
		vi.runAllTimers();
		expect(element.children).toHaveLength(laid);
	});
});
