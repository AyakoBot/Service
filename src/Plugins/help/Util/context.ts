import type { APIInteraction } from 'discord-api-types/v10';

import { commandMentions } from '../../../Util/commandMention.js';
import { blankSession, type SessionEntry } from '../Classes/HelpSession.js';
import { buildCatalog } from './catalog.js';
import type { ViewContext } from './render.js';
import type HelpPlugin from '../Plugin.js';

const emptyMention = (name: string): string => `\`/${name}\``;

export const contextFor = async function (
 this: HelpPlugin,
 cmd: APIInteraction,
 sessionId: string,
 session: SessionEntry,
): Promise<ViewContext> {
 const api = await this.getInteractionAPI(cmd);
 const [data, t, mention] = await Promise.all([
  this.help.read(cmd),
  this.t(cmd.guild_id ?? null),
  commandMentions.call(api).catch(() => emptyMention),
 ]);

 return {
  data,
  catalog: buildCatalog(data),
  emotes: this.client.emojis.for(api),
  mention,
  plugin: this,
  session,
  sessionId,
  t,
 };
};

export const fleetContext = function (this: HelpPlugin, cmd: APIInteraction): Promise<ViewContext> {
 return contextFor.call(this, cmd, '', blankSession);
};
