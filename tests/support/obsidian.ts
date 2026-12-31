// Stands in for the "obsidian" package, which only holds types. vitest.config.ts sends the imports here.
// Lifecycle and front matter do what Obsidian does. What only draws does nothing.
import moment from 'moment';
import { parse, stringify } from 'yaml';
import { FakeElement } from './elements';

// What the plugin asked Obsidian to add. Taken away with it, like the real ones.
export interface Registered {
	views: string[];
	commands: string[];
	ribbon: { icon: string; title: string }[];
	codeBlocks: string[];
	bases: string[];
	protocols: string[];
	settingTabs: number;
}
export const registered: Registered = { views: [], commands: [], ribbon: [], codeBlocks: [], bases: [], protocols: [], settingTabs: 0 };

export interface EventRef { source: Events; name: string; callback: (...values: never[]) => unknown }

export class Events {
	private refs: EventRef[] = [];

	on(name: string, callback: EventRef['callback']): EventRef {
		const ref = { source: this, name, callback };
		this.refs.push(ref);
		return ref;
	}

	offref(ref: EventRef): void {
		this.refs = this.refs.filter(other => other !== ref);
	}

	trigger(name: string, ...values: unknown[]): void {
		for (const ref of [...this.refs]) if (ref.name === name) ref.callback(...values as never[]);
	}

	get listeners(): number {
		return this.refs.length;
	}
}

export class Component {
	private isLoaded = false;
	private readonly children: Component[] = [];
	private readonly cleaning: (() => unknown)[] = [];

	load(): unknown {
		if (this.isLoaded) return undefined;
		this.isLoaded = true;
		const loading = this.onload();
		for (const child of [...this.children]) child.load();
		return loading;
	}

	onload(): unknown { return undefined; }

	unload(): void {
		if (!this.isLoaded) return;
		this.isLoaded = false;
		while (this.children.length > 0) this.children.pop()?.unload();
		while (this.cleaning.length > 0) this.cleaning.pop()?.();
		this.onunload();
	}

	onunload(): void {}

	addChild<T extends Component>(child: T): T {
		this.children.push(child);
		if (this.isLoaded) child.load();
		return child;
	}

	removeChild<T extends Component>(child: T): T {
		const i = this.children.indexOf(child);
		if (i >= 0) this.children.splice(i, 1)[0]?.unload();
		return child;
	}

	register(clean: () => unknown): void { this.cleaning.push(clean); }
	registerEvent(ref: EventRef): void { this.register(() => ref.source.offref(ref)); }
	registerInterval(id: number): number {
		this.register(() => window.clearInterval(id));
		return id;
	}

	registerDomEvent(): void {}
}

const without = <T>(list: T[], item: T) => { const i = list.indexOf(item); if (i >= 0) list.splice(i, 1); };

interface Adapter { exists(path: string): Promise<boolean>; read(path: string): Promise<string>; write(path: string, content: string): Promise<void> }

export class Plugin extends Component {
	constructor(readonly app: { vault: { adapter: Adapter } }, readonly manifest: { id: string; dir: string }) { super(); }

	private keep<T>(list: T[], item: T): void {
		list.push(item);
		this.register(() => without(list, item));
	}

	// Nothing saved yet: null. Unreadable: undefined
	async loadData(): Promise<unknown> {
		const { vault: { adapter } } = this.app;
		if (!await adapter.exists(`${this.manifest.dir}/data.json`)) return null;
		try {
			return JSON.parse(await adapter.read(`${this.manifest.dir}/data.json`)) as unknown;
		} catch {
			return undefined;
		}
	}

	async saveData(data: unknown): Promise<void> {
		await this.app.vault.adapter.write(`${this.manifest.dir}/data.json`, JSON.stringify(data, null, 2));
	}

	registerView(type: string): void {
		if (registered.views.includes(type)) throw new Error(`Attempting to register an existing view type "${type}"`);
		this.keep(registered.views, type);
	}

	addCommand<T extends { id: string }>(command: T): T {
		this.keep(registered.commands, command.id);
		return command;
	}

	removeCommand(id: string): void { without(registered.commands, id); }
	addRibbonIcon(icon: string, title: string): FakeElement {
		this.keep(registered.ribbon, { icon, title });
		return new FakeElement();
	}

	addSettingTab(): void { registered.settingTabs++; this.register(() => registered.settingTabs--); }
	registerMarkdownCodeBlockProcessor(language: string): void { this.keep(registered.codeBlocks, language); }
	registerBasesView(id: string): boolean { this.keep(registered.bases, id); return true; }
	registerObsidianProtocolHandler(action: string): void { this.keep(registered.protocols, action); }
}

export class TAbstractFile {
	constructor(public path: string) {}
	get name(): string { return this.path.split('/').pop() ?? ''; }
	get parent(): TFolder { return new TFolder(this.path.split('/').slice(0, -1).join('/') || '/'); }
}
export class TFolder extends TAbstractFile {}
export class TFile extends TAbstractFile {
	stat = { ctime: 0, mtime: 0, size: 0 };
	get extension(): string { return this.name.includes('.') ? this.name.split('.').pop() ?? '' : ''; }
	get basename(): string { return this.name.replace(/\.[^.]*$/, ''); }
}

// Messages on the screen, oldest first
export const notices: Notice[] = [];
export class Notice {
	readonly messageEl = new FakeElement();
	constructor(message: string | FakeElement) {
		this.setMessage(message);
		notices.push(this);
	}

	setMessage(message: string | FakeElement): this {
		this.messageEl.empty();
		this.messageEl.append(message);
		return this;
	}

	hide(): void { without(notices, this); }
}

class Screen extends Component {
	readonly containerEl = new FakeElement();
	readonly contentEl = new FakeElement();
	open(): void {}
	close(): void {}
}
export class Modal extends Screen {}
export class SuggestModal extends Modal {}
export class FuzzySuggestModal extends SuggestModal {}
export class AbstractInputSuggest extends Screen {}
export class ItemView extends Screen {}
export class FileView extends ItemView {}
export class BasesView extends Screen {}
export class PluginSettingTab extends Screen {
	update(): void {}
	display(): void {}
}
export class MarkdownRenderChild extends Screen {}
export class Menu {}
export class Scope {}
export class Setting {}
export const MarkdownRenderer = {};
export const Platform = { isMobile: false, isPhone: false, isTablet: false, isDesktop: true, isDesktopApp: true, isMobileApp: false };
export const setIcon = () => undefined;
export const debounce = <T>(action: T): T => action;

export { moment };
export const getLanguage = () => 'en';
export const requireApiVersion = () => true;
// A test can answer in the place of the sites
export interface Answer { status: number; headers: Record<string, string>; json: unknown; arrayBuffer: ArrayBuffer }
export const network: { asked: string[]; answer: ((url: string) => Promise<Answer>) | null } = { asked: [], answer: null };
export const requestUrl = async ({ url }: { url: string }): Promise<Answer> => {
	network.asked.push(url);
	if (!network.answer) throw new Error('No network in the tests');
	return network.answer(url);
};
export const base64ToArrayBuffer = (text: string) => Uint8Array.from(Buffer.from(text, 'base64')).buffer;

export const normalizePath = (path: string) => path.replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, '').normalize('NFC') || '/';
export const getLinkpath = (link: string) => link.split('#')[0] ?? '';
export const parseYaml = (text: string): unknown => parse(text) as unknown;
export const stringifyYaml = (value: unknown) => stringify(value, { nullStr: '', lineWidth: 0, aliasDuplicateObjects: false });
export function getFrontMatterInfo(content: string): { exists: boolean; frontmatter: string; from: number; to: number; contentStart: number } {
	const open = /^---\r?\n/.exec(content)?.[0].length ?? 0;
	const close = /\n(---[ \t]*)(\r?\n|$)/.exec(content);
	if (!open || !close) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
	const to = close.index + 1;
	return { exists: true, frontmatter: content.slice(open, to), from: open, to, contentStart: close.index + close[0].length };
}
export function parseFrontMatterAliases(frontmatter: Record<string, unknown>): string[] | null {
	const { aliases } = frontmatter;
	return Array.isArray(aliases) ? aliases.map(String) : typeof aliases === 'string' ? [aliases] : null;
}
