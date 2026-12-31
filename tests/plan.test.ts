import { describe, expect, it } from 'vitest';
import { chosenReleases, writeCalendar } from '../src/modules/screen/domain/calendar';
import { likelyDays, littleFacts, longestStreak, watchlistTime } from '../src/modules/screen/domain/littleFacts';
import { isPlanDone, nextDay, nextSaturday, planReleases, plansOf } from '../src/modules/screen/domain/plan';
import { countChanges, stillWanted, withoutSkipped } from '../src/modules/screen/domain/refreshPreview';
import { fillKeys, forgetKeys, toSave, type SecretStore } from '../src/core/settings/secretKeys';
import { SECRET_IDS } from '../src/modules/screen/settings';
import { media } from './helpers';

const TODAY = '2026-12-27';

describe('planned viewings', () => {
	it('reads the day and sorts them', () => {
		const items = [media({ planned: '2027-01-02' }), media({ Title: 'Ran', planned: '2026-12-25' }), media({ planned: 'one day' }), media()];
		expect(plansOf(items).map(({ date, media }) => [date, media.title])).toEqual([['2026-12-25', 'Ran'], ['2027-01-02', 'Heat']]);
	});
	it('is over once watched, not when an old viewing is written down', () => {
		expect(isPlanDone('2027-01-02', TODAY, TODAY)).toBe(true);
		expect(isPlanDone('2026-12-25', '2026-12-25', TODAY)).toBe(true);
		expect(isPlanDone('2026-12-25', '2026-12-26', TODAY)).toBe(true);
		expect(isPlanDone('2027-01-02', '2019-05-01', TODAY)).toBe(false);
		expect(isPlanDone(null, TODAY, TODAY)).toBe(false);
	});
	it('proposes the next Saturday', () => {
		expect(nextSaturday(new Date(2026, 11, 27))).toBe('2027-01-02');
		expect(nextSaturday(new Date(2027, 0, 1))).toBe('2027-01-02');
		expect(nextSaturday(new Date(2027, 0, 2))).toBe('2027-01-09');
		expect(nextDay(new Date(2026, 11, 31))).toBe('2027-01-01');
	});
	it('goes in the calendar, apart from the release of the same film', () => {
		const plans = planReleases([media({ planned: '2027-01-02' }), media({ planned: '2026-12-25' })], TODAY);
		expect(plans).toHaveLength(1);
		expect(writeCalendar(plans, 'none', 'x', new Date())).toContain('UID:movie-949-planned@seen-and-noted');
		expect(chosenReleases(plans, { films: false, episodes: false, reminder: 'none' })).toHaveLength(1);
		expect(chosenReleases(plans, { films: true, episodes: true, planned: false, reminder: 'none' })).toHaveLength(0);
	});
});

describe('little facts', () => {
	it('finds the longest streak, across months', () => {
		expect(longestStreak(['2026-02-01', '2026-01-30', '2026-01-31', '2026-03-05', '2026-01-31'])).toEqual({ days: 3, from: '2026-01-30', to: '2026-02-01' });
		expect(longestStreak(['2026-01-01', '2026-01-03'])).toBeNull();
		// Clocks change on this day
		expect(longestStreak(['2026-03-28', '2026-03-29', '2026-03-30'])?.days).toBe(3);
	});
	it('ignores notes written all at once', () => {
		const bulk = Array.from({ length: 6 }, () => ({ ...media({ watched: [TODAY] }), isDateEstimated: true }));
		expect(likelyDays(bulk)).toEqual([]);
		expect(likelyDays(bulk.slice(0, 2))).toHaveLength(2);
	});
	it('tells how long the watchlist lasts', () => {
		const list = [
			media({ Status: 'Watchlist', Duration: '120 minutes' }), media({ Status: 'Watchlist', Duration: '0 minutes' }),
			media({ Type: 'Series', Status: 'Watchlist', episode_runtime: 50, total_episodes: 10, episodes_seen: 4 }),
		];
		expect(watchlistTime(list, TODAY)).toEqual({ films: 2, shows: 1, minutes: 420, unknown: 1, endsOn: null });
		const seen = ['2026-12-01', '2026-12-05', '2026-12-10', '2026-12-15', '2026-12-20'].map(date => media({ watched: [date], Duration: '120 minutes' }));
		// 600 minutes in 30 days: 20 a day, 21 days
		expect(watchlistTime([...list, ...seen], TODAY)?.endsOn).toBe('2027-01-17');
		expect(watchlistTime(seen, TODAY)).toBeNull();
	});
	it('follows the year', () => {
		const items = [media({ watched: ['2025-05-01', '2026-05-01'], release_date: '1995-01-01', Duration: '170 minutes' }), media({ Title: 'Ran', watched: ['2026-05-01'], release_date: '1985-01-01' })];
		const all = littleFacts(items, null);
		expect([all.again?.count, all.busiest, all.oldest?.title, all.longest?.title]).toEqual([2, { date: '2026-05-01', count: 2 }, 'Ran', 'Heat']);
		const old = littleFacts(items, 2025);
		expect([old.again, old.busiest, old.oldest?.title]).toEqual([null, null, 'Heat']);
	});
});

describe('preview of an update', () => {
	const preview = { media: media(), before: { Title: 'Heat', Popularity: 1 }, after: { Title: 'Chaleur', aliases: ['Heat'], Popularity: 2 } };
	it('keeps the title and its alias together', () => {
		expect(withoutSkipped(preview.after, ['Title'])).toEqual({ Popularity: 2 });
		expect(withoutSkipped({ aliases: ['x'] }, ['Title'])).toEqual({ aliases: ['x'] });
		expect(countChanges([preview])).toEqual([{ name: 'Popularity', count: 1 }, { name: 'Title', count: 1 }]);
	});
	it('leaves alone what changed since', () => {
		expect(stillWanted({ Title: 'Heat', Popularity: 5 }, preview, [])).toEqual({ Title: 'Chaleur', aliases: ['Heat'] });
	});
});

describe('keys out of the vault', () => {
	const make = (isBroken = false) => {
		const kept = new Map<string, string>();
		const store: SecretStore = { getSecret: id => kept.get(id) ?? null, setSecret: (id, value) => { if (isBroken) throw new Error('locked'); kept.set(id, value); } };
		return { kept, store };
	};
	const settings = { apiKey: 'abc', omdbKey: '', tvdbKey: '', tvdbPinKey: '', dogDieKey: '', jellyfinToken: '', stremioToken: '', nuvioToken: '', traktToken: '', simklToken: '', malToken: '', anilistToken: '', secretKeys: true };
	it('leaves data.json only once it is kept', () => {
		const { store } = make();
		expect(toSave(settings, store, SECRET_IDS).apiKey).toBe('');
		expect(settings.apiKey).toBe('abc');
		expect(toSave(settings, make(true).store, SECRET_IDS).apiKey).toBe('abc');
		expect(toSave(settings, null, SECRET_IDS).apiKey).toBe('abc');
		expect(toSave({ ...settings, secretKeys: false }, store, SECRET_IDS).apiKey).toBe('abc');
	});
	it('comes back at the next start', () => {
		const { store } = make();
		const read = toSave(settings, store, SECRET_IDS);
		fillKeys(read, store, SECRET_IDS);
		expect(read.apiKey).toBe('abc');
	});
	it('is not lost on a second device that was open', () => {
		const { kept, store } = make();
		const read = { apiKey: '', omdbKey: '', tvdbKey: '', tvdbPinKey: '', dogDieKey: '', jellyfinToken: '', stremioToken: '', nuvioToken: '', traktToken: '', simklToken: '', malToken: '', anilistToken: '', secretKeys: true };
		fillKeys(read, store, SECRET_IDS, settings);
		expect([read.apiKey, kept.get('seen-and-noted-tmdb')]).toEqual(['abc', 'abc']);
	});
	it('leaves nothing behind when it is turned off', () => {
		const { kept, store } = make();
		toSave(settings, store, SECRET_IDS);
		forgetKeys(store, SECRET_IDS);
		expect(kept.get('seen-and-noted-tmdb')).toBe('');
	});
});
