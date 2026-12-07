import { RequestHandlerError } from '@ayako/api';

import {
 assertChannelAccess,
 assertDashboardAccess,
 resolveChannel,
 type ActionCard,
 type ActionResult,
 type Permission,
} from '../../../Util/dashboardAccess.js';
import { BridgeError } from '../../settings/Util/bridgeGuard.js';
import { GreetingKind } from '../Classes/Enums.js';
import type WelcomePlugin from '../Plugin.js';

import { countGifs, extractGifUrls, listGifs, saveGifUrls } from './gifPool.js';

const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const SCAN_LIMIT = PAGE_SIZE * MAX_PAGES;
const SCAN_BUDGET_MS = 20_000;
const LIST_PAGE_SIZE = 25;
const IMPORT_PERMS: Permission[] = ['ViewChannel', 'ReadMessageHistory'];
const ORIGIN = 'welcome.gifImport';

const invalidRequest = () => new BridgeError(400, 'Invalid request');

export const assertKind = (kind: GreetingKind) => {
 if (!Object.values(GreetingKind).includes(kind)) throw invalidRequest();
};

const scanChannel = async function (this: WelcomePlugin, guildId: string, channelId: string) {
 const api = await this.getAPI(guildId);
 const started = Date.now();
 const urls = new Set<string>();
 let scanned = 0;
 let before: string | undefined;

 for (let page = 0; page < MAX_PAGES; page += 1) {
  if (Date.now() - started >= SCAN_BUDGET_MS) return { scanned, urls: [...urls], partial: true };

  const messages = await api.channels.getMessages(
   channelId,
   { limit: PAGE_SIZE, before },
   { origin: ORIGIN, reason: 'Importing GIFs from the Dashboard' },
  );
  if (messages instanceof RequestHandlerError) return { scanned, urls: [...urls], partial: true };

  scanned += messages.length;
  messages.flatMap(extractGifUrls).forEach((url) => urls.add(url));
  if (messages.length < PAGE_SIZE) break;
  before = messages.at(-1)?.id;
 }

 return { scanned, urls: [...urls], partial: false };
};

export const checkGifImport = async function (
 this: WelcomePlugin,
 guildId: string,
 userId: string,
 kind: GreetingKind,
 channelId: string,
): Promise<ActionCard> {
 assertKind(kind);
 await assertDashboardAccess.call(this, guildId, userId);
 await assertChannelAccess.call(this, guildId, userId, channelId, IMPORT_PERMS);

 const channel = await resolveChannel.call(this, guildId, channelId);
 const t = await this.t(guildId);
 if ('nsfw' in channel && channel.nsfw) {
  throw new BridgeError(422, 'Age-restricted channel', undefined, t.gifImport.ageRestricted());
 }

 return {
  title: t.gifImport.title(),
  rows: [
   { label: t.gifImport.pool(), value: t.settings.groups[kind]() },
   { label: t.base.t.Channel(), value: channelId },
   { label: t.gifImport.limit(), value: t.gifImport.limitValue({ count: SCAN_LIMIT }) },
  ],
  consequences: [
   t.gifImport.scans({ count: SCAN_LIMIT }),
   t.gifImport.shownIn[kind](),
   t.gifImport.removable(),
  ],
  channels: [channelId],
 };
};

export const runGifImport = async function (
 this: WelcomePlugin,
 guildId: string,
 userId: string,
 kind: GreetingKind,
 channelId: string,
): Promise<ActionResult> {
 await checkGifImport.call(this, guildId, userId, kind, channelId);

 const { scanned, urls, partial } = await scanChannel.call(this, guildId, channelId);
 const { added } = await saveGifUrls.call(this, guildId, kind, urls);
 const result = { scanned, found: urls.length, added, alreadySaved: urls.length - added, partial };

 const t = await this.t(guildId);
 const summary = t.gifImport.summary(result);
 return { result, summary: partial ? `${summary} ${t.gifImport.stoppedEarly()}` : summary };
};

export const listPoolGifs = async function (
 this: WelcomePlugin,
 guildId: string,
 userId: string,
 kind: GreetingKind,
 page: number,
): Promise<{ total: number; items: { id: string; url: string }[] }> {
 assertKind(kind);
 await assertDashboardAccess.call(this, guildId, userId);

 const total = await countGifs.call(this, guildId, kind);
 const skip = Math.max(0, Math.floor(page) || 0) * LIST_PAGE_SIZE;
 const items = total ? await listGifs.call(this, guildId, kind, skip, LIST_PAGE_SIZE) : [];
 return { total, items };
};

export const deletePoolGif = async function (
 this: WelcomePlugin,
 guildId: string,
 userId: string,
 kind: GreetingKind,
 id: string,
): Promise<boolean> {
 assertKind(kind);
 if (typeof id !== 'string') throw invalidRequest();
 await assertDashboardAccess.call(this, guildId, userId);

 const { count } = await this.client.db.client.welcomeGif.deleteMany({
  where: { id, guild: guildId, kind },
 });
 return count > 0;
};
