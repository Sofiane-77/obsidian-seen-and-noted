import { createTexts } from './texts';

// What the plugin itself says, whatever the modules are
export const hostEn = {
	damaged: 'Seen & Noted cannot read its settings, so nothing is written over them. A sync may still be running: wait a little and try again. Your notes are fine.',
	tryAgain: 'Try again',
	newSettings: 'Start with new settings',
	damagedFixed: 'Settings found again.',
	damagedKept: 'New settings. Your notes are still there: enter your TMDB key and your notes folder again. The old file is kept here: {path}',
	'error.unknown': 'Something went wrong: {message}',
};

export const hostFr: Record<keyof typeof hostEn, string> = {
	damaged: 'Seen & Noted n’arrive pas à lire ses réglages, donc rien n’est écrit par-dessus. Une synchronisation est peut-être en cours : attends un peu et réessaie. Tes fichiers vont bien.',
	tryAgain: 'Réessayer',
	newSettings: 'Repartir avec des réglages neufs',
	damagedFixed: 'Réglages retrouvés.',
	damagedKept: 'Réglages neufs. Tes fichiers sont toujours là : redonne ta clé TMDB et ton dossier de fichiers. L’ancien fichier est gardé ici : {path}',
	'error.unknown': 'Un problème est survenu : {message}',
};

export const { t: hostText } = createTexts({ en: hostEn, fr: hostFr });
