import { meaningOf, toText, WATCHED_STATUSES, type Frontmatter, type Media } from './media';

// Where a movie was left, in minutes from its start

// Seen to the end or back in the watchlist: there is nothing to pick up any more
export function endStop(current: Frontmatter, changes: Frontmatter): Frontmatter {
	if (!('stopped_at' in current) || 'stopped_at' in changes || !('Status' in changes)) return {};
	return ['Watchlist', ...WATCHED_STATUSES].includes(meaningOf(toText(changes['Status']))) ? { stopped_at: undefined } : {};
}

// null: not known
export function minutesLeft({ stoppedAt, runtime }: Pick<Media, 'stoppedAt' | 'runtime'>): number | null {
	return stoppedAt !== null && runtime !== null && runtime > stoppedAt ? runtime - stoppedAt : null;
}
