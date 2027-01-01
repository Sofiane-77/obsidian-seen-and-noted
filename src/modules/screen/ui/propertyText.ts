import { getLanguage } from 'obsidian';
import { toBritish } from '../../../core/i18n/british';
import { toList, toText } from '../domain/frontmatter';
import { isUsualMood } from '../domain/moods';
import { PROPERTIES } from '../domain/noteProperties';
import { readWarnings } from '../domain/warnings';
import { formatDate, formatDuration, formatNumber, formatRating, isFrench, statusLabel, t, warningLabel } from '../i18n';

// How a change of a note is told. In the notes and in the settings, the properties keep their real names.
const LONGEST = 240;

const ENGLISH: Record<string, string> = {
	original_title: 'Original title', latin_title: 'Title in Latin letters', Rating: 'My rating', rating_details: 'Rating by criterion', favorite: 'Favorite', rewatch: 'To rewatch', watched: 'Watched on',
	watch_notes: 'Opinions by viewing', seen_without_date: 'Seen without a date (times)', started: 'Started on', stopped_at: 'Stopped at', added: 'Added on', planned: 'Planned for', planned_at: 'Planned where', quotes: 'Quotes', moods: 'Moods', content_warnings: 'Content warnings', reported_warnings: 'Reported warnings', disputed_warnings: 'Disputed warnings', unlikely_warnings: 'Unlikely warnings', warnings_page: 'Page of the warnings', warnings_checked: 'Warnings checked on', 'TMDB ID': 'TMDB number', imdb_id: 'IMDb number', found_on: 'Found on',
	tmdb_banner: 'TMDB banner', cast_roles: 'Roles', banner: 'Banner', banner_position: 'Banner position', overview: 'Overview', release_date: 'Release date', age_rating: 'Age rating', 'Avg vote': 'TMDB rating', imdb_rating: 'IMDb rating', rotten_tomatoes: 'Rotten Tomatoes (%)', metacritic: 'Metacritic', tagline: 'Tagline', awards: 'Awards', based_on: 'Based on',
	original_language: 'Original language', origin_country: 'Country', trailer: 'Trailer', belongs_to_collection: 'Saga', saga_number: 'Number in the saga',
	production_company: 'Studios', network: 'Original network', 'Available On': 'Available on', budget: 'Budget', revenue: 'Revenue', 'First Air Date': 'First aired',
	total_seasons: 'Seasons', season_episodes: 'Episodes per season', total_episodes: 'Episodes', episodes_seen: 'Episodes watched', seen_episodes: 'Which episodes', skipped_episodes: 'Skipped episodes',
	episode_notes: 'Opinions by episode', episode_dates: 'Episode dates', earlier_runs: 'Earlier viewings', episode_runtime: 'Episode length', last_episode_date: 'Last episode',
	in_production: 'In production',
};
// One line each: their commas are part of the text
const LINES = ['rating_details', 'watch_notes', 'episode_notes', 'episode_dates', 'earlier_runs', 'quotes'];
const RATED = ['rating_details', 'watch_notes', 'episode_notes', 'earlier_runs'];
// 2016 is a year, not 2,016
const NOT_COUNTS = ['TMDB ID', 'release_date', 'First Air Date'];
const FREE = ['overview', 'tagline', 'quotes', 'Title', 'original_title', 'aliases'];

export function propertyLabel(name: string): string {
	if (name === 'aliases') return t('otherTitles');
	if (name === 'tags') return 'Tags';
	if (isFrench()) return PROPERTIES.find(property => property.name === name)?.french ?? name;
	const label = ENGLISH[name] ?? name;
	return getLanguage() === 'en-GB' && name in ENGLISH ? toBritish(label) : label;
}

const oneLine = (name: string, value: unknown): string => {
	if (name === 'stopped_at' && typeof value === 'number') return formatDuration(value);
	if (typeof value === 'number' && !NOT_COUNTS.includes(name)) return formatNumber(value, 3);
	if (value === true) return t('yes');
	const text = toText(value);
	if (FREE.includes(name)) return text;
	const dated = text.replace(LINES.includes(name) ? /^\d{4}-\d{2}-\d{2}(?: → \d{4}-\d{2}-\d{2})?/ : /^\d{4}-\d{2}-\d{2}$/, dates => dates.split(' → ').map(formatDate).join(' → '));
	const told = name === 'watch_notes' ? dated.replace(/ · from: (\d{4}-\d{2}-\d{2})(?= ·|$)/, (_, date: string) => ` · ${t('change.started', { date: formatDate(date) })}`) : dated;
	return RATED.includes(name) ? told.replace(/ · (\d(?:[.,]\d{1,3})?)\/5(?= ·|$)/, (_, rating: string) => ` · ${formatRating(Number(rating.replace(',', '.')))}`) : told;
};

export function valueText(name: string, value: unknown): string {
	if (name === 'Rating') return typeof value === 'number' && value > 0 ? formatRating(value) : '—';
	if (name === 'Status' && toText(value)) return statusLabel(toText(value));
	if (name === 'content_warnings' || /^(?:reported|disputed|unlikely)_warnings$/.test(name)) return readWarnings(value).map(warningLabel).join(', ') || '—';
	if (name === 'moods') return toList(value).map(word => isUsualMood(word) ? t(`mood.${word}`) : word).join(', ') || '—';
	const text = Array.isArray(value) ? value.map(item => oneLine(name, item)).join(LINES.includes(name) ? '\n' : ', ') : oneLine(name, value);
	return text.length > LONGEST ? `${text.slice(0, LONGEST).trimEnd()}…` : text || '—';
}
