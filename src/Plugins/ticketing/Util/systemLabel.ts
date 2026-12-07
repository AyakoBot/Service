import type { TicketSetting } from '@ayako/database';

import type TicketPlugin from '../Plugin.js';

export const systemDisplayLabel = (
 t: Awaited<ReturnType<TicketPlugin['t']>>,
 row: TicketSetting,
): string => row.name || t.settings.systemLabel({ id: `#${String(row.id).slice(-4)}` });

export const kindOptionLabel = (
 t: Awaited<ReturnType<TicketPlugin['t']>>,
 kind: TicketSetting,
): string => systemDisplayLabel(t, kind).slice(0, 100);
