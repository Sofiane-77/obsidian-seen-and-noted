import { TFile } from 'obsidian';
import { type Media } from '../domain/media';
import { t } from '../i18n';
import { packEntry } from '../domain/history';
import { type UndoEntry } from './noteStore';
import { dogDieKey, type TitleVotes, wantedTitle, type WantedTitle } from '../providers/dogDie';
import { isNoteOld, readNotedVotes, type SubjectVotes, toldBySubject, VOTES_PROPERTIES, votesBySubject, writeVotes } from '../domain/dogDie';
import type { ScreenModule } from '../module';
import { notBack, takeBack } from './takeBack';

const NO_VOTES = Object.fromEntries(VOTES_PROPERTIES.map(name => [name, undefined]));

// The warnings of the user and the votes of DoesTheDogDie, in the notes or asked to the site
export class WarningVotes {
	constructor(private readonly plugin: ScreenModule) {}

	usesDogDie(): boolean {
		return this.plugin.settings.warnings && this.plugin.settings.dogDieKey.trim() !== '';
	}

	// With the votes in the notes, they are still there without a key
	showsDogDie(): boolean {
		return this.usesDogDie() || (this.plugin.settings.warnings && this.plugin.settings.dogDieNotes);
	}

	private notedVotes(title: WantedTitle, media: Media | null): TitleVotes | null {
		if (!media || !this.plugin.settings.warnings || !this.plugin.settings.dogDieNotes) return null;
		const noted = readNotedVotes(this.plugin.library.notes.frontmatter(media));
		const page = this.plugin.settings.dogDiePages[dogDieKey(title)];
		// Another page was chosen since
		if (!noted || (page !== undefined && page !== noted.id)) return null;
		// The numbers, as long as they are still here
		const known = this.usesDogDie() ? this.plugin.dogDie.known(title) : null;
		return known?.id === noted.id && known.checkedOn >= noted.checkedOn ? known : { ...noted, name: '', year: null, votes: [] };
	}

	subjectsOf({ told, votes }: TitleVotes): SubjectVotes[] {
		const { warningSubjects, dogDieTopics } = this.plugin.settings;
		return told ? toldBySubject({ told }, warningSubjects, dogDieTopics) : votesBySubject(votes, warningSubjects, dogDieTopics);
	}

	knownVotes(title: WantedTitle, media: Media | null): TitleVotes | null {
		return this.notedVotes(title, media) ?? (this.usesDogDie() ? this.plugin.dogDie.known(title) : null);
	}

	// The note first, when the user keeps them there. Their site is asked once, then only for a recent title, other subjects or "Update".
	async readVotes(title: WantedTitle, media: Media | null, isAgain = false): Promise<TitleVotes | null> {
		const { settings } = this.plugin;
		const noted = this.notedVotes(title, media);
		if (noted && !isAgain && (!this.usesDogDie() || !isNoteOld(noted, title.year, settings.dogDieSubjectsOn, Date.now()))) return noted;
		let votes: TitleVotes | null;
		try {
			votes = await this.plugin.dogDie.votes(title, isAgain);
		} catch (error) {
			if (noted && !isAgain) return noted;
			throw error;
		}
		if (media && settings.warnings && settings.dogDieNotes) {
			const isRefused = settings.dogDiePages[dogDieKey(title)] === 0;
			this.plugin.dropIfStopped();
			// Gone from their site: what was read stays
			if (!votes && noted && !isRefused) return noted;
			// The votes are shown even if the note cannot be written
			await this.plugin.library.notes.update(media, votes ? writeVotes(votes.id, votes.checkedOn, this.subjectsOf(votes)) : NO_VOTES, true).catch(error => console.warn('Seen & Noted: votes not written', error));
		}
		return votes;
	}

	notesWithVotes(): Media[] {
		return this.plugin.library.all().filter(media => VOTES_PROPERTIES.some(name => name in this.plugin.library.notes.frontmatter(media)));
	}

	async removeVotes(): Promise<void> {
		const entries: { entry: UndoEntry; file: TFile | null }[] = [];
		for (const media of this.notesWithVotes()) {
			const entry = await this.plugin.library.notes.update(media, NO_VOTES);
			if (entry) entries.push({ entry, file: this.plugin.library.notes.file(media) });
		}
		if (entries.length === 0) return;
		this.plugin.changes.record(t('dogDieNotesRemoved', { count: entries.length }), async () => {
			let isDone = false;
			const { failed } = await takeBack(entries, ({ entry: { path } }) => [path], async ({ entry, file }) => { isDone = await this.plugin.library.notes.restore({ ...entry, path: file?.path ?? entry.path }) === true || isDone; });
			if (failed.length > 0) throw notBack(failed, error => this.plugin.describeError(error));
			return isDone;
		}, { always: true, steps: entries.map(({ entry }) => ({ kind: 'note', entry: packEntry(entry) })) });
	}

	// The warnings of the user, then the votes already read: nothing is asked for a list
	warningsOf(media: Media | undefined, title: Pick<WantedTitle, 'type' | 'tmdbId'>): { count: number; isFromSite: boolean } {
		const own = media?.warnings ?? [];
		const votes = this.knownVotes(media ? wantedTitle(media) : { ...title, imdbId: '', titles: [], year: null }, media ?? null);
		const told = votes ? this.subjectsOf(votes).filter(({ verdict, subject }) => verdict === 'yes' && !own.includes(subject)) : [];
		return { count: own.length + told.length, isFromSite: told.length > 0 };
	}
}
