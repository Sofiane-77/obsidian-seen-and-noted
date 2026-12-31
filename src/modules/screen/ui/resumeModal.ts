import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { DEFAULT_SETTINGS, RESUME_LAYOUTS, RESUME_PARTS, type ResumeLayout } from '../settings';
import { ResumeRow } from './resumeRow';

// How what is being watched is shown at the top of the library, with an example that follows the choices
export class ResumeModal extends ModuleModal {
	private example: ResumeRow | null = null;

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('resume'));
		this.render();
	}

	onClose(): void {
		this.example?.destroy();
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		this.example?.destroy();
		contentEl.empty();
		const example = new ResumeRow(plugin, contentEl.createDiv({ cls: 'seen-and-noted seen-and-noted-resume-holder seen-and-noted-resume-example', attr: { inert: '' } }), true);
		this.example = example;
		const save = () => {
			void plugin.saveSettings();
			void example.refresh(true);
		};
		new Setting(contentEl).setName(t('resumeLayout')).addDropdown(dropdown => {
			RESUME_LAYOUTS.forEach(layout => { dropdown.addOption(layout, t(`resumeLayout.${layout}`)); });
			dropdown.setValue(settings.resumeLayout).onChange(value => { settings.resumeLayout = value as ResumeLayout; save(); });
		});
		for (const part of RESUME_PARTS) {
			new Setting(contentEl).setName(t(`resumePart.${part}`)).addToggle(toggle => toggle.setValue(settings.resumeParts.includes(part)).onChange(value => {
				settings.resumeParts = RESUME_PARTS.filter(other => other === part ? value : settings.resumeParts.includes(other));
				save();
			}));
		}
		new Setting(contentEl).addButton(button => button.setButtonText(t('usualChoices')).onClick(() => {
			settings.resumeLayout = DEFAULT_SETTINGS.resumeLayout;
			settings.resumeParts = [...DEFAULT_SETTINGS.resumeParts];
			void plugin.saveSettings();
			this.render();
		}));
		void example.refresh(true);
	}
}
