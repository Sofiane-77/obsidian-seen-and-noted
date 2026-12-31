interface Options { text?: string; cls?: string }

// Enough of an element of Obsidian for the messages: a text and buttons to click
export class FakeElement {
	readonly children: FakeElement[] = [];
	readonly style: string[] = [];
	disabled = false;
	private own = '';
	private readonly listeners: { name: string; callback: (event: unknown) => unknown }[] = [];

	constructor(readonly tag = 'div') {}

	get textContent(): string { return this.own + this.children.map(child => child.textContent).join(' '); }
	get isConnected(): boolean { return false; }
	get doc(): { activeElement: null } { return { activeElement: null }; }
	get ownerDocument(): unknown { return globalThis.document; }

	createEl(tag: string, { text = '' }: Options = {}): FakeElement {
		const element = new FakeElement(tag);
		element.own = text;
		this.children.push(element);
		return element;
	}

	createDiv(options?: Options): FakeElement { return this.createEl('div', options); }
	createSpan(options?: Options): FakeElement { return this.createEl('span', options); }
	append(...items: (string | FakeElement)[]): void {
		for (const item of items) if (typeof item === 'string') this.own += item; else this.children.push(item);
	}

	appendText(text: string): void { this.append(text); }
	setText(text: string): void { this.own = text; }
	empty(): void { this.own = ''; this.children.length = 0; }
	addEventListener(name: string, callback: (event: unknown) => unknown): void { this.listeners.push({ name, callback }); }
	addClass(): void {}
	addClasses(): void {}
	removeClass(): void {}
	hasClass(): boolean { return false; }
	toggleClass(): void {}
	setAttribute(): void {}
	setCssProps(): void {}
	closest(): null { return null; }
	contains(): boolean { return false; }
	querySelector(): null { return null; }

	click(): void {
		for (const { name, callback } of this.listeners) if (name === 'click') callback({ stopPropagation: () => undefined, preventDefault: () => undefined });
	}

	button(text: string): FakeElement {
		const all = (element: FakeElement): FakeElement[] => [element, ...element.children.flatMap(all)];
		const found = all(this).find(({ tag, textContent }) => tag === 'button' && textContent === text);
		if (!found) throw new Error(`No button "${text}" in "${this.textContent}"`);
		return found;
	}
}
