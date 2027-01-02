interface Options { text?: string; cls?: string; attr?: Record<string, unknown> }

// Enough of an element of Obsidian for the messages: a text and buttons to click
export class FakeElement {
	readonly children: FakeElement[] = [];
	readonly style: string[] = [];
	readonly dataset: Record<string, string> = {};
	disabled = false;
	value = '';
	label = '';
	scrollLeft = 0;
	private own = '';
	private readonly listeners: { name: string; callback: (event: unknown) => unknown }[] = [];

	constructor(readonly tag = 'div') {}

	get textContent(): string { return this.own + this.children.map(child => child.textContent).join(' '); }
	get isConnected(): boolean { return false; }
	get doc(): { activeElement: null } { return { activeElement: null }; }
	get ownerDocument(): unknown { return globalThis.document; }

	get childElementCount(): number { return this.children.length; }

	createEl(tag: string, { text = '', attr = {} }: Options = {}): FakeElement {
		const element = new FakeElement(tag);
		element.own = text;
		element.label = String(attr['aria-label'] ?? '');
		this.children.push(element);
		return element;
	}

	createDiv(options?: Options): FakeElement { return this.createEl('div', options); }
	createSpan(options?: Options): FakeElement { return this.createEl('span', options); }
	append(...items: (string | FakeElement)[]): void {
		for (const item of items) if (typeof item === 'string') this.own += item; else this.children.push(item);
	}

	prepend(item: FakeElement): void { this.children.unshift(item); }
	after(): void {}
	appendText(text: string): void { this.append(text); }
	setText(text: string): void { this.empty(); this.own = text; }
	empty(): void { this.own = ''; this.children.length = 0; }
	addEventListener(name: string, callback: (event: unknown) => unknown): void { this.listeners.push({ name, callback }); }
	addClass(): void {}
	addClasses(): void {}
	removeClass(): void {}
	hasClass(): boolean { return false; }
	toggleClass(): void {}
	setAttribute(name: string, value: string): void { if (name === 'aria-label') this.label = value; }
	toggle(): void {}
	focus(): void {}
	hasChildNodes(): boolean { return this.own !== '' || this.children.length > 0; }
	setCssProps(): void {}
	closest(): null { return null; }
	contains(): boolean { return false; }
	querySelector(): null { return null; }

	click(): void { this.fire('click'); }
	fire(event: string): void {
		for (const { name, callback } of this.listeners) if (name === event) callback({ stopPropagation: () => undefined, preventDefault: () => undefined });
	}

	find(isWanted: (element: FakeElement) => boolean): FakeElement {
		const all = (element: FakeElement): FakeElement[] => [element, ...element.children.flatMap(all)];
		const found = all(this).find(isWanted);
		if (!found) throw new Error(`Not in "${this.textContent}"`);
		return found;
	}

	button(text: string): FakeElement {
		return this.find(({ tag, textContent }) => tag === 'button' && textContent === text);
	}
}
