import { normalize } from './text';
import { toList } from './frontmatter';

// What a person can want to know before watching. The notes hold the English name, like the statuses, and any words of the user as they are.
const SUBJECTS: readonly [english: string, french: string][] = [
	['Animal death', 'Mort d’un animal'],
	['Animal cruelty', 'Animal maltraité'],
	['Sexual violence', 'Violences sexuelles'],
	['Domestic violence', 'Violences conjugales'],
	['Violence against children', 'Violences sur un enfant'],
	['Death of a child', 'Mort d’un enfant'],
	['Suicide', 'Suicide'],
	['Self-harm', 'Automutilation'],
	['Death of a loved one', 'Mort d’un proche'],
	['Pregnancy loss', 'Perte d’un bébé'],
	['Serious illness', 'Maladie grave'],
	['Eating disorder', 'Trouble alimentaire'],
	['Drugs or alcohol', 'Drogue ou alcool'],
	['Racism', 'Racisme'],
	['Homophobia or transphobia', 'Homophobie ou transphobie'],
	['Gore', 'Scènes sanglantes'],
	['Torture', 'Torture'],
	['Jump scares', 'Sursauts'],
	['Flashing lights', 'Lumières qui clignotent'],
	['Needles', 'Aiguilles'],
	['Spiders or insects', 'Araignées ou insectes'],
	['Vomiting', 'Vomissements'],
];
export const WARNING_SUBJECTS: readonly string[] = SUBJECTS.map(([english]) => english);
export const TONIGHT_WARNINGS = ['mark', 'hide', 'nothing'] as const;
export type TonightWarnings = typeof TONIGHT_WARNINGS[number];

const keyOf = (name: string) => normalize(name).replace(/\s+/g, ' ').trim();
const BY_NAME = new Map(SUBJECTS.flatMap(([english, french]) => [english, french].map((name): [string, string] => [keyOf(name), english])));

// Written by hand in either language, it is the same subject. A comma would make two of it.
export const warningName = (text: string): string => {
	const name = text.replace(/[,\s]+/g, ' ').trim();
	return BY_NAME.get(keyOf(name)) ?? name;
};

export function joinWarnings(...lists: (readonly string[])[]): string[] {
	const names = new Map<string, string>();
	for (const name of lists.flat().map(warningName)) if (name && !names.has(keyOf(name))) names.set(keyOf(name), name);
	return Array.from(names.values());
}

export const readWarnings = (value: unknown): string[] => joinWarnings(toList(value));

export const warningIn = (name: string, isFrench: boolean): string => (isFrench ? SUBJECTS.find(([english]) => english === name)?.[1] : undefined) ?? name;

// To find them in either language
export const warningWords = (name: string): string[] => Array.from(new Set([name, warningIn(name, true)]));
