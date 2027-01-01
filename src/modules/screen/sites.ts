import { base64ToArrayBuffer, requestUrl, type RequestUrlParam } from 'obsidian';
import { parseEpisodeNotes, seasonRating } from './domain/episodeNotes';
import { ElsewhereClient } from './providers/elsewhere';
import { isObject } from './domain/imports';
import { JsonFile } from './services/jsonFile';
import { gated } from '../../core/http';
import type { SeenAndNotedSettings } from './settings';
import { JellyfinClient, type HttpSend } from './providers/jellyfin';
import { MalClient } from './providers/mal';
import { SimklClient } from './providers/simkl';
import { TraktClient } from './providers/trakt';
import { NuvioClient, readSession } from './providers/nuvio';
import { StremioClient } from './providers/stremio';
import { CinemetaClient } from './providers/cinemeta';
import { OmdbClient } from './providers/omdb';
import { DogDieClient } from './providers/dogDie';
import { SensCritiqueClient } from './providers/sensCritique';
import { WikidataClient } from './providers/wikidata';
import { WikiquoteClient } from './providers/wikiquote';
import { AnilistClient } from './providers/anilist';
import type { AnimeHelp } from './providers/animeAccount';
import { AnimeListClient } from './providers/animeList';
import type { AnimeSite } from './domain/anime';
import { TvdbClient } from './providers/tvdb';
import { TmdbClient, type HttpGet, type HttpResponse } from './providers/tmdb';
import { templateFor } from './domain/template';
import type { ScreenModule } from './module';

// A server at home does not answer from elsewhere, and Obsidian would wait for minutes
const ANSWER_LIMIT = 30_000;
async function withLimit<T>(answer: Promise<T>): Promise<T> {
	let timer = 0;
	const limit = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('No answer')), ANSWER_LIMIT); });
	try {
		return await Promise.race([answer, limit]);
	} finally {
		window.clearTimeout(timer);
	}
}

// It costs a request: not when nobody reads it. A template or a file name can use it without the property.
function wantsSagaNumbers(settings: SeenAndNotedSettings): boolean {
	const { hiddenProperties, fileName } = settings;
	return !hiddenProperties.includes('saga_number') || templateFor(settings, 'Movie') !== '' || /saga/i.test(fileName);
}

// The sites the module asks, each with the way it is allowed to be asked. They are made once, at the start.
export function connectSites(plugin: ScreenModule, file: <T>(name: string, isValid?: (value: unknown) => boolean) => JsonFile<T>): void {
	plugin.tmdb = new TmdbClient(gated(plugin.stopped, async (url: string, headers: Record<string, string>) => {
		const response = await requestUrl({ url, headers, throw: false });
		// The body of an error is not always JSON
		return { status: response.status, headers: response.headers, json: response.status < 300 ? response.json as unknown : null };
	}), () => ({ apiKey: plugin.settings.apiKey, language: plugin.language(), latinTitles: plugin.shows('latinTitles'), sagaNumbers: wantsSagaNumbers(plugin.settings), country: plugin.settings.country, isKeyless: plugin.shows('keyless'), imdbIdOf: (type, id) => plugin.library.find(type, id)?.imdbId ?? '' }), undefined, plugin.offline);

	const send = async (request: RequestUrlParam): Promise<HttpResponse> => {
		const response = await requestUrl({ ...request, throw: false });
		let json: unknown = null;
		try {
			json = response.json as unknown;
		} catch {
			// An error page
		}
		return { status: response.status, headers: response.headers, json };
	};
	// For the sites that inform. The connected accounts are not cut off: a send that was accepted would be forgotten.
	const ask = gated(plugin.stopped, send);
	const get: HttpGet = (url, headers) => ask({ url, headers });
	plugin.cinemeta = new CinemetaClient(get);
	plugin.animeList = new AnimeListClient(get);
	plugin.omdb = new OmdbClient(get, () => plugin.settings.omdbKey);
	plugin.dogDie = new DogDieClient(get, file('doesthedogdie', value => isObject(value) && isObject(value['titles']) && isObject(value['names'])), () => plugin.settings.dogDieKey, () => plugin.settings.dogDiePages);
	plugin.sensCritique = new SensCritiqueClient((url, body, headers) => ask({ url, method: 'POST', contentType: 'application/json', body, headers }));
	const sendJson: HttpSend = ({ body, contentType, ...request }) => withLimit(send({ ...request, ...(body ? { body, contentType: contentType ?? 'application/json' } : {}) }));
	const askJson = gated(plugin.stopped, sendJson);
	plugin.tvdb = new TvdbClient(askJson, () => ({ key: plugin.settings.tvdbKey, pin: plugin.settings.tvdbPinKey }));
	plugin.elsewhere = new ElsewhereClient(get, askJson, plugin.animeList, plugin.tmdb, plugin.tvdb, () => ({ sources: plugin.settings.elsewhereSources, hasTmdbKey: plugin.settings.apiKey !== '', language: plugin.language() }));
	plugin.jellyfin = new JellyfinClient(sendJson, () => {
		const { jellyfin: account, jellyfinToken: token } = plugin.settings;
		return account && token ? { account, token } : null;
	}, plugin.manifest.version);
	plugin.stremio = new StremioClient(sendJson, () => plugin.settings.stremioToken, base64ToArrayBuffer);
	plugin.nuvio = new NuvioClient(sendJson, () => {
		const { nuvio: account, nuvioToken } = plugin.settings;
		const session = readSession(nuvioToken);
		return account && session ? { account, session } : null;
	}, async session => {
		plugin.settings.nuvioToken = JSON.stringify(session);
		await plugin.keepSettings();
	});
	plugin.trakt = new TraktClient(sendJson, plugin.accounts.accountStore('trakt'));
	plugin.simkl = new SimklClient(sendJson, plugin.accounts.accountStore('simkl'), plugin.manifest.version);
	const animeHelp = (site: AnimeSite): AnimeHelp => ({
		list: () => plugin.animeList.load(site), seasons: id => plugin.details.seasonsOf(id),
		seasonRating: ({ type, tmdbId }, season) => {
			const media = plugin.library.find(type, tmdbId);
			const found = media ? seasonRating(parseEpisodeNotes(plugin.library.notes.frontmatter(media)['episode_notes']), season) : null;
			return found && !found.isAverage ? Math.round(found.rating * 2) : null;
		},
	});
	plugin.mal = new MalClient(sendJson, plugin.accounts.accountStore('mal'), animeHelp('mal_id'));
	plugin.anilist = new AnilistClient(sendJson, plugin.accounts.accountStore('anilist'), animeHelp('anilist_id'));
	plugin.wikiquote = new WikiquoteClient(get);
	plugin.wikidata = new WikidataClient(get, () => plugin.language());
}
