import type { App } from 'obsidian';
import { Events, getFrontMatterInfo, parseYaml, stringifyYaml, TFile, TFolder } from './obsidian';

type Properties = Record<string, unknown>;
interface Place { line: number; col: number }
interface Cache { frontmatter?: Properties; links?: { link: string; original: string; position: { start: Place; end: Place } }[]; frontmatterLinks?: { link: string; original: string }[] }

const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

function propertiesOf(content: string): Properties | undefined {
	const { exists, frontmatter } = getFrontMatterInfo(content);
	return exists ? parseYaml(frontmatter) as Properties | null ?? {} : undefined;
}

// The ones of the text, then the ones of the properties, told apart like in Obsidian. It also leaves out the ones in code.
function linksOf(content: string): Pick<Cache, 'links' | 'frontmatterLinks'> {
	const { contentStart } = getFrontMatterInfo(content);
	const lines = (content.slice(0, contentStart).replace(/[^\n]/g, '') + content.slice(contentStart)).split('\n');
	const links = lines.flatMap((text, line) => Array.from(text.matchAll(/\[\[([^\]|]+)[^\]]*\]\]/g), ({ 0: all, 1: link = '', index }) => ({ link, original: all, position: { start: { line, col: index }, end: { line, col: index + all.length } } })));
	const frontmatterLinks = Array.from(content.slice(0, contentStart).matchAll(/\[\[([^\]|]+)[^\]]*\]\]/g), ({ 0: all, 1: link = '' }) => ({ link, original: all }));
	return { ...(links.length > 0 && { links }), ...(frontmatterLinks.length > 0 && { frontmatterLinks }) };
}

// A disk takes a while: a write that nobody waits for is then not done when the next line runs. Turns of the queue
// rather than a timer, so that tests with a fake clock see the same.
const onDisk = async () => { for (let turn = 0; turn < 50; turn++) await null; };

// A vault in memory, with what the plugin uses of the app. A renamed note keeps the same file, like in Obsidian,
// but the links to it are not followed.
export class FakeVault {
	// Obsidian reads a note again a little after it was written: true keeps what it knew until catchUp()
	isLate = false;
	// Paths asked to the adapter, for the files of the plugin
	readonly asked = new Set<string>();
	readonly trashed: string[] = [];
	readonly app: App;
	private readonly notes = new Map<TFile, string>();
	private readonly folders = new Set<string>();
	private readonly files = new Map<string, string>();
	private readonly caches = new Map<TFile, Cache>();
	private readonly waiting = new Set<TFile>();
	private readonly vaultEvents = new Events();
	private readonly cacheEvents = new Events();
	private readonly workspaceEvents = new Events();
	private whenReady: (() => unknown)[] | null = [];
	private clock = 0;

	constructor(notes: Record<string, string> = {}) {
		this.app = this.fakeApp() as App;
		for (const [path, content] of Object.entries(notes)) this.add(path, content);
	}

	// What is listening to the app
	get listeners(): number {
		return this.vaultEvents.listeners + this.cacheEvents.listeners + this.workspaceEvents.listeners;
	}

	get paths(): string[] {
		return [...this.notes.keys()].map(({ path }) => path);
	}

	text(path: string): string {
		return this.notes.get(this.at(path)) ?? '';
	}

	properties(path: string): Properties {
		return propertiesOf(this.text(path)) ?? {};
	}

	at(path: string): TFile {
		const found = this.find(path);
		if (!found) throw new Error(`No note at ${path}`);
		return found;
	}

	// Written by the user or by another plugin
	write(path: string, content: string): void {
		this.set(this.at(path), content);
	}

	// A file next to the notes, such as the ones of the plugin
	file(path: string): string | undefined {
		return this.files.get(path);
	}

	setFile(path: string, content: string): void {
		this.files.set(path, content);
	}

	// Obsidian has read the last changes
	catchUp(): void {
		for (const file of [...this.waiting]) this.index(file);
	}

	// The windows of Obsidian are there
	ready(): void {
		const actions = this.whenReady ?? [];
		this.whenReady = null;
		for (const action of actions) action();
	}

	private find(path: string): TFile | undefined {
		return [...this.notes.keys()].find(file => file.path === path);
	}

	// Two writings never have the same time
	private now(): number {
		return this.clock = Math.max(Date.now(), this.clock + 1);
	}

	private add(path: string, content: string, times: { ctime?: number; mtime?: number } = {}): TFile {
		if (this.find(path)) throw new Error('File already exists.');
		for (let folder = parentOf(path); folder; folder = parentOf(folder)) this.folders.add(folder);
		const file = new TFile(path);
		const now = this.now();
		file.stat = { ctime: now, mtime: now, size: content.length, ...times };
		this.notes.set(file, content);
		this.vaultEvents.trigger('create', file);
		this.changed(file);
		return file;
	}

	private set(file: TFile, content: string): void {
		if (this.notes.get(file) === content) return;
		this.notes.set(file, content);
		file.stat = { ...file.stat, mtime: this.now(), size: content.length };
		this.vaultEvents.trigger('modify', file);
		this.changed(file);
	}

	private changed(file: TFile): void {
		this.waiting.add(file);
		if (!this.isLate) this.index(file);
	}

	private index(file: TFile): void {
		this.waiting.delete(file);
		const content = this.notes.get(file);
		if (content === undefined) return;
		const frontmatter = propertiesOf(content);
		this.caches.set(file, { ...(frontmatter ? { frontmatter } : {}), ...linksOf(content) });
		this.cacheEvents.trigger('changed', file, content, this.caches.get(file));
	}

	private async process(file: TFile, change: (content: string) => string): Promise<string> {
		await onDisk();
		const content = this.notes.get(file);
		if (content === undefined) throw new Error(`File not found: ${file.path}`);
		const next = change(content);
		this.set(file, next);
		return next;
	}

	private fakeApp(): unknown {
		const abstractFile = (path: string) => this.find(path) ?? (this.folders.has(path) ? new TFolder(path) : null);
		const read = async (file: TFile) => this.text(file.path);
		const missing = (path: string) => new Error(`ENOENT: no such file or directory, open '${path}'`);
		const adapter = {
			exists: async (path: string) => { this.asked.add(path); return this.files.has(path) || abstractFile(path) !== null; },
			read: async (path: string) => {
				this.asked.add(path);
				const content = this.files.get(path) ?? (this.find(path) ? this.text(path) : undefined);
				if (content === undefined) throw missing(path);
				return content;
			},
			write: async (path: string, content: string) => { await onDisk(); this.asked.add(path); this.files.set(path, content); },
			append: async (path: string, content: string) => { await onDisk(); this.asked.add(path); this.files.set(path, (this.files.get(path) ?? '') + content); },
			remove: async (path: string) => { await onDisk(); if (!this.files.delete(path)) throw missing(path); },
			readBinary: async (path: string) => new TextEncoder().encode(await adapter.read(path)).buffer,
			writeBinary: async (path: string, data: ArrayBuffer) => adapter.write(path, new TextDecoder().decode(data)),
		};
		const secrets = new Map<string, string>();
		return {
			vault: {
				adapter, configDir: '.obsidian',
				on: (name: string, callback: () => unknown) => this.vaultEvents.on(name, callback),
				getMarkdownFiles: () => [...this.notes.keys()].filter(({ extension }) => extension === 'md'),
				getAbstractFileByPath: abstractFile,
				getFileByPath: (path: string) => this.find(path) ?? null,
				getResourcePath: ({ path }: TFile) => path,
				read, cachedRead: read,
				create: async (path: string, content: string, times?: { ctime?: number; mtime?: number }) => { await onDisk(); return this.add(path, content, times); },
				createFolder: async (path: string) => { this.folders.add(path); },
				process: (file: TFile, change: (content: string) => string) => this.process(file, change),
			},
			metadataCache: {
				on: (name: string, callback: () => unknown) => this.cacheEvents.on(name, callback),
				resolvedLinks: {},
				getFileCache: (file: TFile) => this.caches.get(file) ?? null,
				getFirstLinkpathDest: (link: string) => this.find(link) ?? [...this.notes.keys()].find(({ basename }) => basename === link) ?? null,
			},
			fileManager: {
				processFrontMatter: (file: TFile, change: (properties: Properties) => void) => this.process(file, content => {
					const { exists, from, to, contentStart } = getFrontMatterInfo(content);
					const properties = propertiesOf(content) ?? {};
					change(properties);
					if (Object.keys(properties).length === 0) return exists ? content.slice(contentStart) : content;
					const text = stringifyYaml(properties);
					return exists ? content.slice(0, from) + text + content.slice(to) : `---\n${text}---\n${content}`;
				}).then(() => undefined),
				renameFile: async (file: TFile, path: string) => {
					if (abstractFile(path)) throw new Error('Destination file already exists!');
					await onDisk();
					const oldPath = file.path;
					file.path = path;
					this.vaultEvents.trigger('rename', file, oldPath);
				},
				trashFile: async (file: TFile) => {
					await onDisk();
					this.notes.delete(file);
					this.caches.delete(file);
					this.trashed.push(file.path);
					this.vaultEvents.trigger('delete', file);
				},
			},
			workspace: {
				containerEl: { ownerDocument: globalThis.document, doc: globalThis.document },
				on: (name: string, callback: () => unknown) => this.workspaceEvents.on(name, callback),
				onLayoutReady: (action: () => unknown) => { if (this.whenReady) this.whenReady.push(action); else action(); },
				getLeavesOfType: () => [], iterateAllLeaves: () => undefined,
				detachLeavesOfType: () => undefined,
				getActiveFile: () => null,
			},
			secretStorage: {
				getSecret: (id: string) => secrets.get(id) ?? null,
				setSecret: (id: string, value: string) => { secrets.set(id, value); },
				listSecrets: () => [...secrets.keys()],
			},
			loadLocalStorage: () => null,
			saveLocalStorage: () => undefined,
		};
	}
}
