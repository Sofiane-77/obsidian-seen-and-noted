import { isObject, toObjects, type Json } from './json';
import { newTitle, plainText, toDay, toRating, type ImportedTitle } from './importedTitle';
import { toNumber, toText } from './frontmatter';
import { episodeTitle } from './netflix';
import { columnKey, dateReader, splitYear, toImdbId, type Row } from './table';

// Made by the script "Watch History Exporter for Amazon Prime Video"
export const isPrime = (row: Row) => { const keys = Object.keys(row).map(columnKey); return ['datewatched', 'title', 'episodetitle'].every(key => keys.includes(key)); };

export function readPrime(rows: Row[]): ImportedTitle[] {
	const cells = rows.map(row => Object.fromEntries(Object.entries(row).map(([name, value]) => [columnKey(name), value])));
	const toDate = dateReader(cells.map(row => row['datewatched'] ?? ''));
	return cells.flatMap((row): ImportedTitle[] => {
		const text = toText(row['title']);
		if (!text) return [];
		const date = toDate(row['datewatched'] ?? '');
		const episode = toText(row['episodetitle']);
		if (!episode) return [newTitle({ type: 'Movie', title: text, isWatched: true, viewings: date ? [{ date, rating: null, comment: '' }] : [] })];
		const season = /^(.+?)\s*[-–:,]?\s*(?:season|saison|staffel|temporada|stagione|series)\s+(\d+)$/i.exec(text);
		return [episodeTitle(season?.[1] ?? text, Number(season?.[2] ?? 1), episode.replace(/^(.*?):\s*"(.*)"$/, '$1: $2'), date)];
	});
}

// Filmtipset writes "2004-01-16,Title;183505;3" under a header with semicolons
export const repairFilmtipset = (text: string) => /^\uFEFF?VoteDate;MovieTitle;/.test(text) ? text.replace(/^(\d{4}-\d{2}-\d{2}),(.*)(;-?\d*;\d+)\s*$/gm, (_, day: string, title: string, end: string) => `${day};"${title.replace(/"/g, '""')}"${end}`) : text;

// The activity log of MovieLens has the day of each rating
export const isMovieLensLog = (row: Row) => 'action_type' in row && 'log_json' in row;
export function readMovieLensLog(rows: Row[]): Map<string, string> {
	const days = new Map<string, string>();
	for (const row of rows) {
		if (row['action_type'] !== 'rating') continue;
		try {
			const log: unknown = JSON.parse(row['log_json'] ?? '');
			const day = toDay(row['datetime']);
			if (isObject(log) && log['action'] === 'ADD' && day) days.set(toText(log['movieId']), day);
		} catch {
			// One damaged line
		}
	}
	return days;
}

const tag = (text: string, name: string) => plainText(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1] ?? '');
export const isCritickerXml = (text: string) => /<recentratings>/.test(text.slice(0, 2000));
export function readCritickerXml(text: string): ImportedTitle[] {
	return (text.match(/<film>[\s\S]*?<\/film>/g) ?? []).map(film => newTitle({
		...splitYear(tag(film, 'filmname')), imdbId: toImdbId(tag(film, 'imdbid')), rating: toRating(tag(film, 'rating'), 100),
		isWatched: true, markedOn: toDay(tag(film, 'reviewdate')), comment: tag(film, 'quote'),
	}));
}

function readCinemaniac(data: Json): ImportedTitle[] {
	const ratings = new Map(toObjects(data['ratings']).map(rating => [toNumber(rating['id']), rating['r']]));
	return toObjects(data['movies']).map(movie => {
		const id = toNumber(movie['id_movie']);
		const isWatched = Boolean(toNumber(movie['seen']) ?? movie['seen']);
		const added = toNumber(movie['date']);
		return newTitle({
			type: 'Movie', tmdbId: id, title: toText(movie['title']), year: toNumber(movie['year']), isWatched, rating: isWatched ? toRating(ratings.get(id), 10) : null,
			// The day it was added, not always the one it was watched
			markedOn: isWatched && added ? toDay(new Date(added).toISOString()) : null, comment: isWatched ? toText(movie['note']) : '',
		});
	});
}

function readMubi(items: Json[]): ImportedTitle[] {
	return items.flatMap(item => {
		const film = item['film'];
		if (!isObject(film)) return [];
		return [newTitle({ type: 'Movie', title: toText(film['title']), year: toNumber(film['year']), rating: toRating(item['overall'], 5), isWatched: true, markedOn: toDay(item['updated_at']), comment: toText(item['body']) })];
	});
}

// RatS gathers the ratings of FilmAffinity, Listal and others, always out of 10
function readRats(items: Json[]): ImportedTitle[] {
	return items.flatMap(item => {
		if (!isObject(item['site_data'])) return [];
		const sites = Object.entries(item['site_data']).flatMap(([site, data]) => isObject(data) ? [{ site: site.toUpperCase(), data }] : []);
		const rated = sites.find(({ data }) => data['my_rating'] !== null && data['my_rating'] !== undefined);
		const idOf = (name: string) => toText(sites.find(({ site }) => site === name)?.data['id']);
		return [newTitle({ type: 'Movie', title: toText(item['title']), year: toNumber(item['year']) || null, tmdbId: toNumber(idOf('TMDB')), imdbId: toImdbId(idOf('IMDB')), rating: toRating(rated?.data['my_rating'], 10), isWatched: true })];
	});
}

const SOFA_FILE = /(?:^|\/)(watched|watchlist)(Movie|Show)(?![A-Za-z])/;
function readSofaTime(name: string, items: Json[]): ImportedTitle[] {
	const [, list, kind] = SOFA_FILE.exec(name) ?? [];
	const isWatched = list === 'watched';
	return items.map(item => {
		const date = isWatched && kind === 'Movie' ? toDay(item['addedDate']) : null;
		const episodes = toObjects(item['seasons']).flatMap(season => toObjects(season['episodes']).map(episode => ({ season: toNumber(season['number']) ?? -1, number: toNumber(episode['number']) ?? 0, rating: toRating(episode['rating'], 10), comment: '' })))
			.filter(({ season, number }) => season >= 0 && number > 0);
		return newTitle({
			type: kind === 'Movie' ? 'Movie' : 'Series', title: toText(item['title']), year: toNumber(/^\d{4}/.exec(toText(item['release_date']))?.[0]), tmdbId: toNumber(item['tmdb']), imdbId: toImdbId(toText(item['imdb'])),
			rating: toRating(item['rating'], 10), isWatched, viewings: date ? [{ date, rating: null, comment: '' }] : [],
			episodes: isWatched ? episodes.map(({ season, number }) => ({ season, number })) : [], episodeNotes: isWatched ? episodes.filter(({ rating }) => rating !== null) : [],
		});
	});
}

const flatRow = (item: Json): Row => Object.fromEntries(Object.entries(item).map(([name, value]) => [name, toText(value)]));

// null: a list of plain lines, to read like a table
export function readJson(name: string, data: unknown): { titles: ImportedTitle[] } | { rows: Row[] } {
	const items = toObjects(data);
	if (SOFA_FILE.test(name) && items.length > 0) return { titles: readSofaTime(name, items) };
	if (items.some(item => isObject(item['site_data']))) return { titles: readRats(items) };
	if (items.some(item => isObject(item['film']))) return { titles: readMubi(items) };
	if (isObject(data)) {
		if (toObjects(data['movies']).some(movie => 'id_movie' in movie)) return { titles: readCinemaniac(data) };
		if (toObjects(data['ratings']).some(item => isObject(item['film']))) return { titles: readMubi(toObjects(data['ratings'])) };
		// Douban, by the extension dou_archive: films, books and music together
		const records = toObjects(data['records']);
		if (records.length > 0) {
			return { rows: records.filter(record => ['看过', '想看', '在看'].includes(toText(record['statusName']))).map(record => ({
				Title: toText(record['originalTitle']).split(' / ')[0] || toText(record['title']), Year: toText(record['info']), Rating10: toText(record['rating']), Date: toText(record['markedAt']), Review: toText(record['comment']), Status: toText(record['statusName']),
			})) };
		}
	}
	return { rows: items.map(flatRow) };
}
