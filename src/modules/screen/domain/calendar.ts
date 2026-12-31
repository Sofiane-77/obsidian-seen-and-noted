import { toLocalDate } from './dates';
import { mediaKey } from './media';
import { episodeCode, type Release } from './schedule';

export const REMINDERS = ['none', 'day', 'before'] as const;
export type Reminder = typeof REMINDERS[number];
export interface CalendarChoices { films: boolean; episodes: boolean; planned?: boolean; reminder: Reminder }

// At 9 in the morning. A whole day starts at midnight.
const TRIGGERS: Record<Reminder, string> = { none: '', day: 'PT9H', before: '-PT15H' };

const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
const compact = (date: string) => date.replace(/-/g, '');

function nextDay(date: string): string {
	const [year, month, day] = date.split('-').map(Number);
	return toLocalDate(new Date(year ?? 0, (month ?? 1) - 1, (day ?? 1) + 1));
}

// A line has 75 bytes at most. The next ones start with a space.
function fold(line: string): string {
	const encoder = new TextEncoder();
	const lines: string[] = [];
	let current = '';
	let size = 0;
	for (const char of line) {
		const length = encoder.encode(char).length;
		if (size + length > 74) {
			lines.push(current);
			current = '';
			size = 0;
		}
		current += char;
		size += length;
	}
	return [...lines, current].join('\r\n ');
}

export const chosenReleases = (releases: Release[], { films, episodes, planned = true }: CalendarChoices) => releases.filter(release => release.isPlanned ? planned : release.episodes.length > 0 ? episodes : films);

// The same title keeps its identifier: a calendar updates what it already has
export function writeCalendar(releases: Release[], reminder: Reminder, name: string, now: Date): string {
	const stamp = `${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
	const events = releases.flatMap(({ date, media, episodes, isPlanned }) => {
		const code = episodeCode(episodes);
		const summary = `${media.title} ${code}`.trim();
		const first = episodes[0];
		return [
			'BEGIN:VEVENT',
			`UID:${mediaKey(media.type, media.tmdbId ?? 0)}${first ? `-S${first.season}E${first.number}` : isPlanned ? '-planned' : ''}@seen-and-noted`,
			`DTSTAMP:${stamp}`,
			`DTSTART;VALUE=DATE:${compact(date)}`,
			`DTEND;VALUE=DATE:${compact(nextDay(date))}`,
			`SUMMARY:${escape(summary)}`,
			...(episodes.some(episode => episode.name) ? [`DESCRIPTION:${escape(episodes.map(episode => `${episode.number}. ${episode.name}`).join('\n'))}`] : []),
			// The day stays free for something else
			'TRANSP:TRANSPARENT',
			...(TRIGGERS[reminder] ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(summary)}`, `TRIGGER:${TRIGGERS[reminder]}`, 'END:VALARM'] : []),
			'END:VEVENT',
		];
	});
	return [...['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Seen & Noted//Obsidian//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escape(name)}`, ...events, 'END:VCALENDAR'].map(fold), ''].join('\r\n');
}
