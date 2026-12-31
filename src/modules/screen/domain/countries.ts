const NAMES = new Map<string, Intl.DisplayNames>();
// Films outlive countries: TMDB keeps codes for these
const GONE: Record<string, [en: string, fr: string]> = {
	SU: ['Soviet Union', 'Union soviétique'], XC: ['Czechoslovakia', 'Tchécoslovaquie'], XG: ['East Germany', 'Allemagne de l’Est'], YU: ['Yugoslavia', 'Yougoslavie'],
};

// The notes have the codes, "FR" or "US": they are the same in every language
export function countryName(code: string, language: string): string {
	const gone = GONE[code];
	if (gone) return gone[language.startsWith('fr') ? 1 : 0];
	if (!/^[A-Z]{2}$/.test(code)) return code;
	const names = NAMES.get(language) ?? new Intl.DisplayNames([language], { type: 'region' });
	NAMES.set(language, names);
	return names.of(code) ?? code;
}

export const countryNames = (code: string): string[] => [code, countryName(code, 'en'), countryName(code, 'fr')];

// The colours of the map: 1 title, 2 to 4, 5 to 9, 10 and more
export const MAP_STEPS = [1, 2, 5, 10] as const;
export const mapStep = (count: number) => MAP_STEPS.filter(least => count >= least).length - 1;

export const COUNTRIES = ('AD AE AF AG AI AL AM AO AR AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY '
	+ 'MA MC MD ME MG MH MK ML MM MN MO MQ MR MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TC TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' ');

// Where the clock is says more than the language: a computer in Brussels is often in "fr-FR". Only zones of one country.
const ZONES: Record<string, string> = {
	AT: 'Vienna', BE: 'Brussels', BG: 'Sofia', CH: 'Zurich', CZ: 'Prague', DE: 'Berlin', DK: 'Copenhagen', EE: 'Tallinn', ES: 'Madrid Canary', FI: 'Helsinki', FR: 'Paris', GB: 'London', GR: 'Athens', HU: 'Budapest', IE: 'Dublin', IT: 'Rome', LT: 'Vilnius', LU: 'Luxembourg', LV: 'Riga',
	NL: 'Amsterdam', NO: 'Oslo', PL: 'Warsaw', PT: 'Lisbon', RO: 'Bucharest', RU: 'Moscow', SE: 'Stockholm', TR: 'Istanbul', UA: 'Kiev Kyiv', CA: 'Toronto Montreal Vancouver Edmonton Winnipeg Halifax Regina St_Johns', US: 'New_York Chicago Denver Los_Angeles Phoenix Anchorage Honolulu Detroit',
	AR: 'Buenos_Aires', BR: 'Sao_Paulo', CL: 'Santiago', CO: 'Bogota', MX: 'Mexico_City', PE: 'Lima', AU: 'Sydney Melbourne Brisbane Perth Adelaide', NZ: 'Auckland', CN: 'Shanghai', HK: 'Hong_Kong', ID: 'Jakarta', IL: 'Jerusalem', IN: 'Calcutta Kolkata', JP: 'Tokyo', KR: 'Seoul', PH: 'Manila', SG: 'Singapore', TH: 'Bangkok', TW: 'Taipei', VN: 'Saigon Ho_Chi_Minh',
	DZ: 'Algiers', EG: 'Cairo', MA: 'Casablanca', TN: 'Tunis', ZA: 'Johannesburg', RE: 'Reunion', GP: 'Guadeloupe', MQ: 'Martinique', NC: 'Noumea',
};

// The first guess only: the settings and the lists of films in cinemas let the user change it
export function guessCountry(timeZone: string, language: string): string {
	const city = timeZone.split('/').pop() ?? '';
	const byClock = city ? Object.keys(ZONES).find(code => ZONES[code]?.split(' ').includes(city)) : undefined;
	if (byClock) return byClock;
	try {
		const region = new Intl.Locale(language).maximize().region ?? '';
		return COUNTRIES.includes(region) ? region : 'US';
	} catch {
		return 'US';
	}
}
