import { RequestHandlerError } from '@ayako/api';
import type { Giveaway } from '@ayako/database';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import {
 arm,
 claim,
 dataKey,
 disarm,
 isArmed,
 scanDataKeys,
 stripDataPrefix,
 stripMarkerPrefix,
} from '../../../Util/schedule.js';
import { coalesceMs, origin } from '../constants.js';
import type GiveawaysPlugin from '../Plugin.js';

import { authorAPI } from './authorAPI.js';
import { resolveSurface } from './resolveSurface.js';

const renderPrefix = 'giveaways:render:';
const renderKey = (messageId: string) => `${renderPrefix}${messageId}`;

const write = async function (this: GiveawaysPlugin, giveaway: Giveaway) {
 const api = await authorAPI.call(this, giveaway.guild, giveaway.channel, giveaway.message);
 const surface = await resolveSurface.call(this, giveaway, api);

 const res = await new MessagePayload(this.client, { origin, reason: 'Updating giveaway' })
  .setFlags(surface.flags)
  .setContent(surface.content)
  .setEmbeds(surface.embeds)
  .setComponents(surface.components)
  .edit(giveaway.channel, giveaway.message, giveaway.guild, api);
 if (res instanceof RequestHandlerError) this.nonFatalError(res, 'renderGiveaway');
};

const armRender = async function (this: GiveawaysPlugin, messageId: string) {
 const key = renderKey(messageId);
 if (await isArmed.call(this.client, key)) return;

 await arm.call(this.client, key, '1', coalesceMs / 1000);
};

export const renderSoon = function (this: GiveawaysPlugin, messageId: string) {
 armRender.call(this, messageId).catch((e: Error) => this.nonFatalError(e, 'renderSoon'));
};

export const cancelRender = function (this: GiveawaysPlugin, messageId: string) {
 return disarm.call(this.client, renderKey(messageId));
};

export const renderExpired = async function (this: GiveawaysPlugin, rawKey: string) {
 const key = stripMarkerPrefix(rawKey);
 if (!key.startsWith(renderPrefix) || !this.isEnabled()) return;
 if ((await claim.call(this.client, key)) === null) return;

 const row = await this.client.db.client.giveaway.findUnique({
  where: { message: key.slice(renderPrefix.length) },
 });
 if (row) await write.call(this, row);
};

export const reconcileRenders = async function (this: GiveawaysPlugin) {
 const raws = await scanDataKeys.call(this.client, `${dataKey(renderPrefix)}*`);

 for (const raw of raws) {
  const key = stripDataPrefix(raw);
  if (!(await isArmed.call(this.client, key))) await renderExpired.call(this, key);
 }
};

export default async function renderGiveaway(this: GiveawaysPlugin, giveaway: Giveaway) {
 await cancelRender.call(this, giveaway.message);

 await write.call(this, giveaway);
}
