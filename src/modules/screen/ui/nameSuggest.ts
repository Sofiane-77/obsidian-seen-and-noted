import { AbstractInputSuggest, type App } from 'obsidian';
import type { Media } from '../domain/media';
import { normalize } from '../domain/search';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';

// Names already used. In a list, only the one being typed is completed.
class NameSuggest extends AbstractInputSuggest<string> {
	constructor(app: App, private readonly input: HTMLInputElement, private readonly names: () => string[], private readonly isList: boolean) {
		super(app, input);
	}

	private parts(): string[] {
		return this.isList ? this.input.value.split(',').map(part => part.trim()) : [this.input.value.trim()];
	}

	getSuggestions(): string[] {
		const parts = this.parts();
		const typed = normalize(parts.pop() ?? '');
		return this.names().filter(name => normalize(name).includes(typed) && normalize(name) !== typed && !parts.includes(name)).slice(0, 8);
	}

	renderSuggestion(name: string, element: HTMLElement): void {
		element.setText(name);
	}

	selectSuggestion(name: string): void {
		this.input.value = [...this.parts().slice(0, -1), name].join(', ');
		this.close();
		// Written by code: the browser does not tell
		this.input.dispatchEvent(new Event('change'));
	}
}

// Where to watch a title that is planned: its platforms first, then the places already used
export function planPlaceInput(parent: HTMLElement, plugin: SeenAndNotedPlugin, media: Media): HTMLInputElement {
	const input = parent.createEl('input', { type: 'text', value: media.plannedAt, placeholder: t('planPlaceIdea'), attr: { 'aria-label': t('planPlace') } });
	new NameSuggest(plugin.app, input, () => Array.from(new Set([
		...media.providers, ...plugin.library.all().flatMap(({ company, plannedAt }) => [...company.map(({ place }) => place), plannedAt]).sort((a, b) => a.localeCompare(b)), ...plugin.myPlatforms(),
	])).filter(Boolean), false);
	return input;
}

// "With" and "where", next to a viewing
export function companyInputs(parent: HTMLElement, plugin: SeenAndNotedPlugin, people: string[], place: string): { people: HTMLInputElement; place: HTMLInputElement } {
	const known = (read: (company: { people: string[]; place: string }) => string[]) => () =>
		Array.from(new Set(plugin.library.all().flatMap(({ company }) => company.flatMap(read)))).filter(Boolean).sort((a, b) => a.localeCompare(b));
	const create = (value: string, label: string) => parent.createEl('input', { type: 'text', value, placeholder: label, attr: { 'aria-label': label } });
	const peopleInput = create(people.join(', '), t('seenWith'));
	const placeInput = create(place, t('seenAt'));
	new NameSuggest(plugin.app, peopleInput, known(({ people }) => people), true);
	new NameSuggest(plugin.app, placeInput, known(({ place }) => [place]), false);
	return { people: peopleInput, place: placeInput };
}
