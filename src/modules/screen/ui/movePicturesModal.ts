import { ModuleModal } from '../../../core/modal';
import { Setting, type TFile } from 'obsidian';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';

export interface PictureMove { kind: 'poster' | 'banner'; from: string; to: string; files: TFile[] }
export interface PictureFolders { poster: string; banner: string }

export const pictureFoldersOf = ({ posters }: ScreenModule): PictureFolders => ({ poster: posters.folder(), banner: posters.bannerFolder() });

// Only the kind whose folder is another one now, even when both were in the same place
export function pictureMoves(plugin: ScreenModule, before: PictureFolders): PictureMove[] {
	const after = pictureFoldersOf(plugin);
	return (['poster', 'banner'] as const)
		.filter(kind => before[kind] !== after[kind])
		.map(kind => ({ kind, from: before[kind], to: after[kind], files: plugin.posters.saved(before[kind], kind) }))
		.filter(({ files }) => files.length > 0);
}

export class MovePicturesModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule, private readonly moves: PictureMove[]) {
		super(plugin);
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
				void this.plugin.run(() => this.plugin.pictures.movePictures(this.moves));
			}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
