import type { StatsBlock } from '../domain/order';
import { t, type Key } from '../i18n';

const NAMES: Partial<Record<StatsBlock, Key>> = { goal: 'feature.goal', watchlistTime: 'feature.watchlistTime', memories: 'onThisDay', dayGrid: 'feature.dayGrid', months: 'viewingsByMonth', ratings: 'yourRatings', criteria: 'criteriaTitle', littleFacts: 'feature.littleFacts' };
export const statsBlockName = (name: StatsBlock) => t(NAMES[name] ?? name as Key);
