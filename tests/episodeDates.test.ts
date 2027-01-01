import { describe, expect, it, vi } from 'vitest';
import { changeEpisodeDate, countByDay, datesOf, episodeDateProperties, newEpisodeDates, parseEpisodeDates } from '../src/modules/screen/domain/episodeDates';
import { parseSeen } from '../src/modules/screen/domain/episodes';
import { previewImport } from '../src/modules/screen/domain/importPreview';
import { withoutEpisodeDates } from '../src/modules/screen/domain/imports';
import { mergeTitles, newTitle } from '../src/modules/screen/domain/importedTitle';
import { viewingDays } from '../src/modules/screen/domain/media';
import { readNetflix } from '../src/modules/screen/domain/netflix';
import { computeRecap } from '../src/modules/screen/domain/recap';
import { computeStats, viewingYears } from '../src/modules/screen/domain/stats';
import { readTvTime } from '../src/modules/screen/domain/tvTime';
import { withEstimate } from '../src/modules/screen/domain/watchDates';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const at = (season: number, number: number, ...dates: string[]) => ({ season, number, dates });

describe('dates of episodes', () => {
	it('take one line a day', () => {
		const added = [at(3, 1, '2026-07-03'), at(3, 2, '2026-07-03'), at(2, 10, '2026-07-03'), at(3, 3, '2026-07-04')];
		const written = episodeDateProperties({}, parseSeen(['S2E1-10', 'S3E1-3']), added);
		expect(written).toEqual({ episode_dates: ['2026-07-03 · S2E10, S3E1-2', '2026-07-04 · S3E3'] });
		const dates = parseEpisodeDates(written['episode_dates']);
		expect(datesOf(dates, { season: 3, number: 2 })).toEqual(['2026-07-03']);
		expect(countByDay(dates)).toEqual([{ date: '2026-07-03', count: 3 }, { date: '2026-07-04', count: 1 }]);
	});
	it('go away with an unticked episode, and leave the rest alone', () => {
		const current = { episode_dates: ['2026-07-03 · S1E1-2', 'with my sister', '2026-13-45 · S1E1'] };
		expect(episodeDateProperties(current, parseSeen(['S1E1']), [])).toEqual({ episode_dates: ['2026-07-03 · S1E1', 'with my sister', '2026-13-45 · S1E1'] });
		expect(episodeDateProperties(current, parseSeen(['S1E1-2']), [])).toEqual({});
		expect(episodeDateProperties({}, parseSeen(['S1E1']), [])).toEqual({});
	});
	it('can be corrected', () => {
		const current = { episode_dates: ['2025-01-01 · S1E1', '2026-07-03 · S1E1-2'] };
		expect(changeEpisodeDate(current, { season: 1, number: 1 }, '2026-07-01')).toEqual({ episode_dates: ['2025-01-01 · S1E1', '2026-07-01 · S1E1', '2026-07-03 · S1E2'] });
		expect(changeEpisodeDate({ episode_dates: '2026-07-03 · S1E1' }, { season: 1, number: 1 }, null)).toEqual({ episode_dates: [] });
	});
	it('from an import never replace the ones of the note, nor count a site filled in at once', () => {
		const current = { episode_dates: ['2026-07-03 · S1E1'] };
		expect(newEpisodeDates(current, [at(1, 1, '2020-01-01'), at(1, 2, '2020-01-02'), { season: 1, number: 3 }])).toEqual([at(1, 2, '2020-01-02')]);
		expect(newEpisodeDates({}, Array.from({ length: 13 }, (_, i) => at(1, i + 1, '2020-01-01')))).toEqual([]);
		expect(newEpisodeDates({}, Array.from({ length: 12 }, (_, i) => at(1, i + 1, '2020-01-01')))).toHaveLength(12);
	});
	it('are read from Netflix and TV Time', () => {
		const lines = readNetflix([{ Title: 'Teach You: Season 1: Episode 2', Date: '6/28/26' }, { Title: 'Teach You: Season 1: Episode 2', Date: '6/30/26' }, { Title: 'Dark: Season 1: Secrets', Date: '6/28/26' }], null);
		const [first, second, named] = lines;
		if (!first || !second) throw new Error('Not read');
		expect(mergeTitles(first, second).episodes).toEqual([at(1, 2, '2026-06-28', '2026-06-30')]);
		expect(named?.episodeNames).toEqual([{ season: 1, name: 'Secrets', dates: ['2026-06-28'] }]);
		expect(withoutEpisodeDates(first).episodes).toEqual([{ season: 1, number: 2 }]);
		const [show] = readTvTime([{ name: 'seen_episode.csv', text: 'tv_show_name,episode_season_number,episode_number,created_at\nDark,1,2,2020-05-01 12:00:00' }]);
		expect(show?.episodes).toEqual([at(1, 2, '2020-05-01')]);
	});
	it('are a change on their own when the episodes were already there', () => {
		const title = newTitle({ type: 'Series', title: 'Dark', status: 'In Progress', episodes: [at(1, 1, '2020-01-01')] });
		const current = { Status: 'In Progress', seen_episodes: ['S1E1'] };
		expect(previewImport(current, 'Series', title, false)).toMatchObject({ kind: 'changed', episodes: 0, episodeDates: 1 });
		expect(previewImport({ ...current, episode_dates: ['2019-01-01 · S1E1'] }, 'Series', title, false).kind).toBe('same');
	});
});

describe('shows in the figures', () => {
	const dark = { ...media({ Title: 'Dark', Type: 'Series', Status: 'In Progress', episode_runtime: 50, episodes_seen: 12 }, 'dark.md'), episodeDays: [{ date: '2025-12-31', count: 2 }, { date: '2026-01-02', count: 4 }, { date: '2026-01-03', count: 1 }] };
	const film = media({ Title: 'Heat', Duration: '170', watched: ['2026-01-02'] }, 'heat.md');
	it('count once a day, with the time of each episode', () => {
		expect(viewingYears([dark, film])).toEqual([2026, 2025]);
		expect(computeStats([dark, film], 2026)).toMatchObject({ movies: 1, shows: 1, viewings: 3, minutes: 170 + 250, episodes: [{ name: 'Dark', count: 5 }] });
		expect(computeStats([dark], null)).toMatchObject({ minutes: 600, episodes: [{ name: 'Dark', count: 12 }] });
	});
	it('give the marathon of the year', () => {
		expect(computeRecap([dark, film], 2026, () => [])).toMatchObject({ episodeCount: 5, marathon: { title: 'Dark', date: '2026-01-02', count: 4 }, busiestDay: { date: '2026-01-02', count: 2 } });
		expect(computeRecap([dark], 2025, () => []).marathon).toBeNull();
	});
	it('do not need the day of the note any more', () => {
		expect(withEstimate({ ...dark, status: 'Complete' }, Date.parse('2026-05-05'))).toMatchObject({ isDateEstimated: false, watched: [] });
		expect(viewingDays({ watched: ['2026-01-02'], episodeDays: dark.episodeDays })).toEqual(['2025-12-31', '2026-01-02', '2026-01-03']);
	});
});
