import { Modal, Setting, type TFile } from 'obsidian';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { buttonLine } from './components';

export interface PictureMove { kind: 'poster' | 'banner'; from: string; to: string; files: TFile[] }
export interface PictureFolders { poster: string; banner: string }

export const pictureFoldersOf = ({ posters }: SeenAndNotedPlugin): PictureFolders => ({ poster: posters.folder(), banner: posters.bannerFolder() });

// Only the kind whose folder is another one now, even when both were in the same place
export function pictureMoves(plugin: SeenAndNotedPlugin, before: PictureFolders): PictureMove[] {
	const after = pictureFoldersOf(plugin);
	return (['poster', 'banner'] as const)
		.filter(kind => before[kind] !== after[kind])
		.map(kind => ({ kind, from: before[kind], to: after[kind], files: plugin.posters.saved(before[kind], kind) }))
		.filter(({ files }) => files.length > 0);
}

export class MovePicturesModal extends Modal {
	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly moves: PictureMove[]) {
		super(plugin.app);
	}

	onOpen(): void {
		this.setTitle(t('movePictures'));
		const { contentEl } = this;
		for (const { kind, from, to, files } of this.moves) {
			new Setting(contentEl).setName(t(kind === 'poster' ? 'movePosters' : 'moveBanners', { count: files.length })).setDesc(t('moveFromTo', { from, to }));
		}
		contentEl.createEl('p', { cls: 'setting-item-description', text: t('movePicturesHelp') });
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('leavePictures')).onClick(() => this.close()))
			.addButton(button => button.setButtonText(t('moveThem')).setCta().onClick(() => {
				this.close();
				void this.plugin.run(() => this.plugin.movePictures(this.moves));
			}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
