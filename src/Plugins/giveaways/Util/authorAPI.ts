import { RequestHandlerError, type API } from '@ayako/api';

import { origin } from '../constants.js';
import type GiveawaysPlugin from '../Plugin.js';

const authors = new Map<string, string>();

const fetchAuthor = async function (
 this: GiveawaysPlugin,
 api: API,
 channelId: string,
 messageId: string,
): Promise<string | null> {
 const cached = await this.client.cache.messages.get(messageId);
 if (cached?.author_id) return cached.author_id;

 const fetched = await api.channels.getMessage(channelId, messageId, {
  origin,
  reason: 'Resolving giveaway message author',
 });
 if (fetched instanceof RequestHandlerError) return null;

 return fetched.author_id ?? null;
};

const authorOf = async function (
 this: GiveawaysPlugin,
 api: API,
 channelId: string,
 messageId: string,
): Promise<string | null> {
 const known = authors.get(messageId);
 if (known) return known;

 const author = await fetchAuthor.call(this, api, channelId, messageId);
 if (author) authors.set(messageId, author);

 return author;
};

export const authorAPI = async function (
 this: GiveawaysPlugin,
 guildId: string,
 channelId: string,
 messageId: string,
): Promise<API> {
 const preferred = await this.api(guildId);
 const author = await authorOf.call(this, preferred, channelId, messageId);
 if (!author || preferred.botId === author) return preferred;

 const candidates = [
  await this.client.getCustomAPI(guildId),
  this.getPluginAPI(guildId),
  this.client.getBaseAPI(guildId),
 ];

 return candidates.find((api) => api?.botId === author) ?? preferred;
};
