import { createTexts } from '../../../core/i18n/texts';
import { outOf } from '../domain/rating';
import { en } from './en';
import { fr } from './fr';

export type Key = keyof typeof en;

export const { t, inEveryLanguage } = createTexts({ en, fr }, { outOf });
