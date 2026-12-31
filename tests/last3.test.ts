import { expect, it } from 'vitest';
import { chosenReleases, writeCalendar } from '../src/modules/screen/domain/calendar';
import { countSeen, formatSeen, joinEpisodes, parseSeen, showStatus, skippedProperty, type Episode } from '../src/modules/screen/domain/episodes';
import { imageExtension } from '../src/modules/screen/domain/poster';
import { media } from './helpers';

it('skips episodes without counting them', () => {
	const seen = parseSeen(['S1E1-3']);
	const skipped = parseSeen(['S1E4-5']);
	const done = joinEpisodes(seen, skipped);
	expect(formatSeen(done)).toEqual(['S1E1-5']);
	expect([countSeen(seen), countSeen(done)]).toEqual([3, 5]);
	expect(skippedProperty(skipped, parseSeen(['S1E4-5']))).toEqual({});
	expect(skippedProperty(skipped, new Map())).toEqual({ skipped_episodes: [] });
	// All of it is seen or skipped
	expect(showStatus('In Progress', 3, 0, 5, true)).toBe('Complete');
	expect(showStatus('In Progress', 3, 0, 5, false)).toBe('In Progress');
	expect(showStatus('Watchlist', 0, 0, 5, true)).toBe('Watchlist');
});

const episode = (number: number, name = ''): Episode => ({ season: 2, number, name, airDate: '2026-12-31', runtime: null, overview: '' });
const film = { date: '2027-01-05', media: media({ Title: 'Me, Myself; I' }), episodes: [] };
const show = { date: '2026-12-31', media: media({ Title: 'Fargo', Type: 'Series', 'TMDB ID': 60622 }), episodes: [episode(6, 'Été'.repeat(40)), episode(7, 'Fin')] };

it('writes a calendar', () => {
	const text = writeCalendar([show, film], 'before', 'Films et séries', new Date(Date.UTC(2026, 11, 27, 8, 5, 9)));
	const lines = text.split('\r\n');
	expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
	expect(lines.every(line => new TextEncoder().encode(line).length <= 75)).toBe(true);
	const whole = text.replace(/\r\n /g, '');
	expect(whole).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
	expect(whole).toContain('SUMMARY:Fargo S2E6-7');
	expect(whole).toContain('SUMMARY:Me\\, Myself\\; I');
	expect(whole).toContain(`DESCRIPTION:6. ${'Été'.repeat(40)}\\n7. Fin`);
	expect(whole).toContain('DTSTAMP:20261227T080509Z');
	expect(whole.match(/TRIGGER:-PT15H/g)).toHaveLength(2);
	expect(new Set(whole.match(/UID:.*/g)).size).toBe(2);
	expect(writeCalendar([film], 'none', 'x', new Date())).not.toContain('VALARM');
});

it('keeps what was chosen', () => {
	expect(chosenReleases([show, film], { films: false, episodes: true, reminder: 'none' })).toEqual([show]);
	expect(chosenReleases([show, film], { films: true, episodes: false, reminder: 'none' })).toEqual([film]);
});

it('knows the type of an image', () => {
	const of = (...bytes: number[]) => imageExtension(new Uint8Array(bytes).buffer);
	expect([of(0xff, 0xd8), of(0x89, 0x50), of(0x52, 0x49)]).toEqual(['jpg', 'png', 'webp']);
});
