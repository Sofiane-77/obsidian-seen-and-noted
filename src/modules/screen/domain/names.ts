import type { SeenAndNotedSettings } from '../settings';
import { hasFeature } from './features';
import { withOneGenreName } from './genres';
import type { Media } from './media';

const CHANNEL = / (?:Amazon|Apple TV|Roku Premium) Channel$/i;
// The same films, with another price
const PLANS = / (?:Standard with Ads|Basic with Ads|with Ads)$/i;
const SAME: Record<string, string> = {
	'paramount+': 'Paramount Plus', 'paramount plus premium': 'Paramount Plus', 'paramount plus essential': 'Paramount Plus', 'paramount plus basic': 'Paramount Plus',
	'peacock premium': 'Peacock', 'peacock premium plus': 'Peacock', 'disney+': 'Disney Plus', 'apple tv+': 'Apple TV', 'apple tv plus': 'Apple TV',
	'anime digital network': 'Animation Digital Network', 'prime video': 'Amazon Prime Video', 'netflix basic': 'Netflix',
};

// A channel is the same platform, paid through another one
export function platformName(name: string, mergeChannels = true): string {
	if (!mergeChannels && CHANNEL.test(name)) return name;
	const short = name.replace(CHANNEL, '').replace(PLANS, '').trim();
	return SAME[short.toLowerCase()] ?? (short || name);
}

// "John Wick Collection", "OSS 117 - Saga"
export function sagaName(name: string): string {
	const short = name.replace(/(?:\s+-)?\s+(?:\((?:collection|saga)\)|collection|saga)$/i, '').trim();
	return short || name;
}

type NameSettings = Pick<SeenAndNotedSettings, 'hiddenFeatures' | 'mergeChannels'>;

export function platformNames(names: readonly string[], { hiddenFeatures, mergeChannels }: NameSettings): string[] {
	return hasFeature(hiddenFeatures, 'onePlatformName') ? Array.from(new Set(names.map(name => platformName(name, mergeChannels)))) : [...names];
}

// What is shown. The note keeps its own words.
export function withShownNames(media: Media, settings: NameSettings, language: string): Media {
	const shown = hasFeature(settings.hiddenFeatures, 'oneGenreName') ? withOneGenreName(media, language) : media;
	return {
		...shown,
		providers: platformNames(shown.providers, settings),
		collection: hasFeature(settings.hiddenFeatures, 'shortSagas') ? sagaName(shown.collection) : shown.collection,
	};
}
