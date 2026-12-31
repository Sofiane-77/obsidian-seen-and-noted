import { describe, expect, it } from 'vitest';
import { hasInterest, INTERESTS, NOT_ESSENTIAL, presetOf, setInterest, type Interest } from '../src/modules/screen/domain/features';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';

const names = Object.keys(INTERESTS) as Interest[];

describe('interests', () => {
	it('are together all that the essentials leave out, each once', () => {
		expect(names.flatMap(name => [...INTERESTS[name]]).sort()).toEqual([...NOT_ESSENTIAL].sort());
	});
	it('go from the essentials to everything and back', () => {
		const all = names.reduce<string[]>((hidden, name) => setInterest(hidden, name, true), [...NOT_ESSENTIAL]);
		expect(presetOf(all)).toBe('all');
		expect(presetOf(names.reduce((hidden, name) => setInterest(hidden, name, false), all))).toBe('essential');
	});
	it('leave alone what was hidden by hand', () => {
		const hidden = setInterest(['ratings', 'awards'], 'games', true);
		expect(hidden).toEqual(['ratings', 'awards']);
		expect(hasInterest(hidden, 'details')).toBe(false);
		expect(hasInterest(setInterest(hidden, 'details', true), 'details')).toBe(true);
		expect(setInterest(hidden, 'details', true)).toEqual(['ratings']);
	});
});

it('lists the platforms of a country, the best known first', async () => {
	const urls: string[] = [];
	const client = new TmdbClient(async url => {
		urls.push(url);
		const results = url.includes('/movie') ? [{ provider_name: 'Small', display_priorities: { FR: 40 } }, { provider_name: 'Netflix', display_priorities: { FR: 0, US: 9 } }] : [{ provider_name: 'ADN', display_priorities: { FR: 5 } }, { provider_name: 'Small', display_priorities: { FR: 3 } }];
		return { status: 200, headers: {}, json: { results } };
	}, () => ({ apiKey: 'k', language: 'fr-FR' }), async () => undefined);
	expect(await client.countryPlatforms('FR')).toEqual(['Netflix', 'Small', 'ADN']);
	expect(urls.every(url => url.includes('watch_region=FR'))).toBe(true);
});
