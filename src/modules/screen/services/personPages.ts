import { normalizePath, stringifyYaml, type App, type TFile } from 'obsidian';
import { sanitizeFileName } from '../domain/filename';
import { parsePerson, personBody, personProperties } from '../domain/personPages';
import { t } from '../i18n';
import type { Library } from '../library';
import type { SeenAndNotedSettings } from '../settings';
import type { Person } from '../domain/person';

export class PersonPages {
	// Obsidian reads a new note a little later: two quick clicks must not make two notes
	private readonly recent = new Map<number, TFile>();

	constructor(private readonly app: App, private readonly library: Library, private readonly settings: () => SeenAndNotedSettings) {}

	folder(): string {
		const { personFolder, folder } = this.settings();
		return normalizePath(personFolder || `${folder || '/'}/${t('personFolder')}`);
	}

	// Which person a note is about
	idOf(file: TFile): number | null {
		return parsePerson(this.library.notes.raw(file));
	}

	// Its note wherever it is, else one the user wrote with the same full name. A single word can be anything.
	find({ id, name }: Pick<Person, 'id' | 'name'>): TFile | null {
		const recent = this.recent.get(id);
		if (recent && this.app.vault.getAbstractFileByPath(recent.path) === recent) return recent;
		const wanted = sanitizeFileName(name).toLowerCase();
		let own: TFile | null = null;
		for (const file of this.app.vault.getMarkdownFiles()) {
			const found = this.idOf(file);
			if (found === id) return file;
			if (found === null && file.basename.toLowerCase() === wanted && (/\s/.test(wanted) || file.parent?.path === this.folder()) && !this.library.at(file.path)) own ??= file;
		}
		return own;
	}

	async create(person: Person): Promise<TFile> {
		const known = this.find(person);
		if (known) return known;
		const { vault, fileManager } = this.app;
		const { personParts, personTitles } = this.settings();
		const folder = this.folder();
		// Each level of a folder written by hand
		const steps = folder.split('/').filter(Boolean);
		for (let i = 1; i <= steps.length; i++) await this.library.notes.ensureFolder(steps.slice(0, i).join('/'));
		const name = sanitizeFileName(person.name);
		let path = normalizePath(`${folder}/${name}.md`);
		for (let i = 0; await vault.adapter.exists(path); i++) path = normalizePath(`${folder}/${name} (${i === 0 ? person.id : `${person.id} ${i + 1}`}).md`);
		const seen = new Map(person.credits.map(credit => [`${credit.type}-${credit.id}`, credit]));
		const links = Array.from(seen.values()).flatMap(credit => {
			const media = this.library.find(credit.type, credit.id);
			const file = media && this.library.notes.file(media);
			if (!media || !file) return [];
			return [{ year: media.year ?? 0, text: `${fileManager.generateMarkdownLink(file, path, '', media.title.replace(/[[\]|]/g, ''))}${media.year ? ` (${media.year})` : ''}` }];
		}).sort((a, b) => b.year - a.year).map(({ text }) => text);
		const file = await vault.create(path, `---\n${stringifyYaml(personProperties(person, personParts)).trimEnd()}\n---\n${personBody(person, personParts, personTitles, { titles: t('personTitlesHeading'), links })}`);
		this.recent.set(person.id, file);
		return file;
	}
}
