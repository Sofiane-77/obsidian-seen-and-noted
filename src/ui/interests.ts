import { hasInterest, INTERESTS, setInterest, type Interest } from '../domain/features';
import { t } from '../i18n';
import type { SeenAndNotedSettings } from '../settings';

// What to add to the essentials, by what people like to do rather than switch by switch
export function renderInterests(parent: HTMLElement, { hiddenFeatures }: SeenAndNotedSettings, onChoose: (hidden: string[], interest: Interest) => void): void {
	const chips = parent.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-interests' });
	for (const interest of Object.keys(INTERESTS) as Interest[]) {
		const isOn = hasInterest(hiddenFeatures, interest);
		const chip = chips.createEl('button', { cls: isOn ? 'is-active' : '', text: t(`interest.${interest}`), attr: { type: 'button', 'aria-pressed': String(isOn), 'data-interest': interest } });
		chip.addEventListener('click', () => onChoose(setInterest(hiddenFeatures, interest, !isOn), interest));
	}
}
