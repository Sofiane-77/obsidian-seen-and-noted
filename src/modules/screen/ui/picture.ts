import { Notice, Platform, setIcon, type App } from 'obsidian';
import { hasFormat, lookOf, PICTURE_FORMATS, PICTURE_LAYOUTS, PICTURE_STYLES, STYLE_LOOKS, type Look, type PictureChoices, type PictureFormat, type PictureKind, type PictureLayout } from '../domain/pictures';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../../../main';
import { UserError } from '../../../core/userError';

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
	return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG')), 'image/png'));
}

export async function copyPicture(canvas: HTMLCanvasElement): Promise<void> {
	const blob = await toBlob(canvas);
	try {
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
	} catch {
		// Some phones refuse pictures in the clipboard
		throw new UserError(t('recapCopyFailed'));
	}
	new Notice(t('recapCopied'));
}

// One notice for all the pages of a story
export async function savePictures(app: App, canvases: HTMLCanvasElement[], name: string): Promise<void> {
	let path = '';
	for (const [i, canvas] of canvases.entries()) {
		const data = await (await toBlob(canvas)).arrayBuffer();
		// The folder chosen in Obsidian for attachments, under a free name
		path = await app.fileManager.getAvailablePathForAttachment(`${name}${canvases.length > 1 ? ` (${i + 1})` : ''}.png`);
		await app.vault.createBinary(path, data);
	}
	new Notice(canvases.length > 1 ? t('recapSavedPages', { count: canvases.length, path }) : t('recapSaved', { path }));
}

const fileOf = (blob: Blob, name: string) => new File([blob], `${name}.png`, { type: 'image/png' });
// The menu of the phone. Not every phone lets Obsidian open it with a picture.
export function canShare(): boolean {
	if (!Platform.isMobile || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
	return navigator.canShare({ files: [fileOf(new Blob(['-'], { type: 'image/png' }), 'picture')] });
}

export async function sharePictures(canvases: HTMLCanvasElement[], name: string): Promise<void> {
	const blobs = await Promise.all(canvases.map(toBlob));
	try {
		await navigator.share({ files: blobs.map((blob, i) => fileOf(blob, canvases.length > 1 ? `${name} (${i + 1})` : name)) });
	} catch (error) {
		// Closed without choosing
		if (error instanceof Error && error.name === 'AbortError') return;
		throw new UserError(t('recapShareFailed'));
	}
}

// Shared where it is possible, copied elsewhere
export const sendLabel = () => t(canShare() ? 'recapShare' : 'recapCopy');
export const sendPicture = (canvas: HTMLCanvasElement, name: string) => canShare() ? sharePictures([canvas], name) : copyPicture(canvas);

const pickOne = <T>(items: readonly T[], current: T): T => {
	const others = items.filter(item => item !== current);
	return others[Math.floor(Math.random() * others.length)] ?? current;
};

// Remembered for the next picture. It changes at once.
export function renderLooks<K extends PictureKind>(parent: HTMLElement, plugin: SeenAndNotedPlugin, kind: K, draw: (look: Look<K>) => void): () => void {
	const { settings } = plugin;
	const layouts: readonly PictureLayout[] = PICTURE_LAYOUTS[kind];
	const look = () => lookOf(kind, settings.pictures);
	const redraw = () => draw(look());
	const options = parent.createDiv({ cls: 'seen-and-noted-looks' });
	const cards = options.createDiv({ cls: 'seen-and-noted-look-cards', attr: { role: 'group' } });
	const theme = plugin.themes.palette(parent.ownerDocument);
	const samples = PICTURE_STYLES.map(style => {
		const { colors: own, end } = STYLE_LOOKS[style];
		const colors = style === 'simple' && theme ? theme : own;
		const card = cards.createEl('button', { cls: 'seen-and-noted-look-card', attr: { type: 'button' } });
		const sample = card.createDiv({ cls: `seen-and-noted-look-sample is-${style}`, text: 'Aa', attr: { 'aria-hidden': 'true' } });
		sample.setCssProps({ '--look-start': colors.background, '--look-end': end ?? colors.background, '--look-text': colors.text, '--look-accent': colors.accent });
		card.createDiv({ text: t(`picture.${style}`) });
		card.addEventListener('click', () => choose({ style }));
		return { style, card };
	});
	const row = options.createDiv({ cls: 'seen-and-noted-toolbar' });
	const select = <T extends string>(label: string, names: readonly T[], text: (name: T) => string, onChange: (name: string) => void) => {
		const element = row.createEl('select', { cls: 'dropdown', attr: { 'aria-label': label } });
		names.forEach(name => element.createEl('option', { value: name, text: text(name) }));
		element.addEventListener('change', () => onChange(element.value));
		return element;
	};
	const layout = select(t('pictureLayout'), layouts, name => t(`layout.${name}`), name => choose({ [kind]: name }));
	const format = select(t('pictureFormat'), PICTURE_FORMATS, name => t(`format.${name}`), name => choose({ format: name }));
	const random = row.createEl('button', { cls: 'seen-and-noted-pick', attr: { type: 'button' } });
	setIcon(random.createSpan(), 'dices');
	random.appendText(t('pictureRandom'));
	random.addEventListener('click', () => choose({ style: pickOne(PICTURE_STYLES, look().style), [kind]: pickOne(layouts, look().layout) }));

	const update = () => {
		const now = look();
		for (const { style, card } of samples) card.setAttribute('aria-pressed', String(style === now.style));
		layout.value = now.layout;
		format.value = now.format;
		Array.from(format.options).forEach(option => { option.disabled = !hasFormat(now.layout, option.value as PictureFormat); });
	};
	const choose = (choice: PictureChoices) => {
		settings.pictures = { ...settings.pictures, ...choice };
		void plugin.keepSettings();
		update();
		redraw();
	};
	update();
	return redraw;
}

let pictures = 0;
// Read aloud, but not shown under the pointer: Obsidian turns every aria-label into a tooltip
export function describePicture(canvas: HTMLCanvasElement, text: string): void {
	canvas.empty();
	const label = canvas.createSpan({ text, attr: { id: `seen-and-noted-picture-${++pictures}` } });
	canvas.setAttribute('role', 'img');
	canvas.setAttribute('aria-labelledby', label.id);
}
