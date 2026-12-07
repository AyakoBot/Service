import { API as CustomAPI } from '@ayako/api';
import { Cache, logger as Logger } from '@ayako/utility';
import { API, GatewayDispatchEvents, type APIApplication } from '@discordjs/core';
import { REST } from '@discordjs/rest';

import GuildSetting from '../Plugins/settings/GuildSetting.js';
import { buildAppIdTokenMap } from '../Util/appIdTokens.js';
import AutomodQueue from '../Util/automodQueue.js';
import RoleWriteQueue from '../Util/roleWriteQueue.js';
import { TokenBreaker } from '../Util/tokenBreaker.js';

import type Plugin from './abstracts/Plugin.js';
import type { BaseLanguage } from './abstracts/Plugin.js';
import Database from './Database.js';
import EmojiRegistry from './EmojiRegistry.js';
import MessageDeletes from './MessageDeletes.js';
import Metrics from './Metrics.js';
import SendMessageCache from './SendMessageCache.js';

export default class Client {
 isDev = process.argv.includes('--dev');

 readonly passive: boolean;
 cache: Cache;
 tokenBreaker: TokenBreaker;
 logger: typeof Logger = Logger;

 private api = new API(
  new REST({
   api: `http://${process.argv.includes('--local') ? 'localhost' : 'nirn'}:8080/api`,
  }).setToken((this.isDev ? process.env.DevToken : process.env.Token)!.replace('Bot ', '')),
 );

 metrics = Metrics;
 db: Database;
 user: APIApplication | null = null;

 debugGuilds = ['298954459172700181', '669893888856817665', '672546390915940405', '1518697272525979648', '1499475512911859763', '1468552297473904777'];
 debugUsers = ['318453143476371456', '564052925828038658', '669915074458025984', '1463063234343862437'];
 cutoverFeatures = ['Ticketing', 'Info', 'Welcome', 'Economy', 'Custom Roles', 'Component Builder', 'Embed Builder', 'Confessions', 'AFK', 'Bump Reminders', 'Giveaways', 'Verification', 'Suggestions'];

 sendMessageCache: SendMessageCache;
 languageCache: Map<string, string> = new Map();

 plugins: Plugin<GatewayDispatchEvents, BaseLanguage>[] = [];

 emojis = new EmojiRegistry(this);
 automod = new AutomodQueue(this);
 roleWrites = new RoleWriteQueue(this);
 messageDeletes: MessageDeletes;

 constructor(options: { passive?: boolean } = {}) {
  this.passive = options.passive ?? false;
  this.cache = new Cache(0, 1, !this.passive);
  this.tokenBreaker = new TokenBreaker(this.cache);
  this.messageDeletes = new MessageDeletes(this);

  this.logger.log('[Client] Initializing Client...');
  this.logger.debug(
   '[Client] Running in',
   process.argv.includes('--dev') ? 'development' : 'production',
   'mode',
  );
  this.logger.debug(
   '[Client] Token start:',
   ((process.argv.includes('--dev') ? process.env.DevToken : process.env.Token) ?? '').split(
    '.',
   )[0],
  );

  this.logger.debug('[Client] Initializing Database...');
  this.db = new Database(this.logger, this.metrics, this.cache);
  this.sendMessageCache = new SendMessageCache(this);

  this.logger.debug('[Client] Registering gateway event handlers...');
  const events = Object.values(GatewayDispatchEvents);

  this.logger.silly('[Client] Registering', events.length, 'gateway events');

  events.forEach((e) => {
   this.logger.silly('[Client] Registering', e, 'gateway event');
   this.cache.on(e, (...args: unknown[]) => this.logger.silly('[Event]', e, args));
  });

  this.api.applications
   .getCurrent()
   .then((app) => {
    this.user = app;
   })
   .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(`Failed to fetch application info during client initialization: ${err}`);
   });

  this.logger.log('[Client] Client initialization complete');
 }

 registerPlugin<E extends GatewayDispatchEvents>(
  // eslint-disable-next-line @typescript-eslint/naming-convention
  PluginClass: new (client: Client) => Plugin<E, BaseLanguage>,
 ) {
  const plugin = new PluginClass(this);

  const exists = this.plugins.find((p) => p.constructor.name === PluginClass.name);
  if (exists) return;

  this.plugins.push(plugin as Plugin<GatewayDispatchEvents, BaseLanguage>);
  if (!this.passive) plugin.start?.();
  this.logger.debug('[Client] Registered plugin:', plugin.name);
  plugin.registerEvents();
 }

 getLocale = async (guildIdOrLocale: bigint | undefined | null | string) => {
  if (!guildIdOrLocale) return 'en-GB';

  if (typeof guildIdOrLocale === 'string' && guildIdOrLocale.includes('-')) return guildIdOrLocale;

  const base = new GuildSetting(this, String(guildIdOrLocale));
  const setting = await base.get();

  return setting?.language || 'en-GB';
 };

 getAPI = async (guildId: string) => this.getBaseAPI(guildId);
 getCustomAPI = async (_guildId: string): Promise<CustomAPI | null> => null;
 getBaseAPI = (guildId = 'this should never appear in logs') =>
  this.apiFor((this.isDev ? process.env.DevToken : process.env.Token)!, guildId);

 getTokenAPI = (token: string, guildId = 'register-token-api') => this.apiFor(token, guildId);

 private passiveAPIs = new Map<string, CustomAPI>();

 apiFor(token: string, guildId: string): CustomAPI {
  const bare = token.replace('Bot ', '');
  if (!this.passive) return new CustomAPI(bare, this.logger, this.cache, guildId);

  const key = `${bare}:${guildId}`;
  const cached = this.passiveAPIs.get(key);
  if (cached) return cached;

  const api = new CustomAPI(bare, this.logger, this.cache, guildId);
  this.passiveAPIs.set(key, api);
  return api;
 }

 private appIdTokens = buildAppIdTokenMap();

 getAppAPI = (applicationId: string, guildId: string): CustomAPI | null => {
  const token = this.appIdTokens.get(applicationId);
  return token ? this.getTokenAPI(token, guildId) : null;
 };

 getBotIdForGuildId = async (_guildId: string) => this.user?.id || '';
}
