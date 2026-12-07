import type { OauthToken as OauthTokenRow, RPSetting as RPSettingRow } from '@ayako/database';
import { resolveGuildApp } from '@ayako/utility';
import type { APIMessageComponentInteraction } from 'discord-api-types/v10';

import type Client from '../../../Classes/Client.js';
import type RPPlugin from '../Plugin.js';

/* eslint-disable @typescript-eslint/naming-convention */
export enum RPManagerErrors {
 manageGuildRequired = 'manageGuildRequired',
 notLoggedIn = 'notLoggedIn',
 badScopes = 'badScopes',
}
/* eslint-enable @typescript-eslint/naming-convention */

export default abstract class DBRPManager {
 plugin: RPPlugin;
 guild: string;
 protected client: Client;

 constructor(plugin: RPPlugin, guildId: string) {
  this.client = plugin.client;
  this.plugin = plugin;
  this.guild = guildId;
 }

 get(): Promise<RPSettingRow | null> {
  return this.client.db.client.rPSetting.findFirst({ where: { guild: this.guild } });
 }

 toggle(_cmd: APIMessageComponentInteraction, active: boolean): Promise<RPSettingRow | null> {
  return this.client.db.client.rPSetting.upsert({
   where: { id: this.guild },
   create: { id: this.guild, guild: this.guild, active },
   update: { active },
  });
 }

 sync(_cmd: APIMessageComponentInteraction): Promise<RPSettingRow | null> {
  return this.client.db.client.rPSetting.upsert({
   where: { id: this.guild },
   create: { id: this.guild, guild: this.guild, lastSyncRun: Date.now() },
   update: { lastSyncRun: Date.now() },
  });
 }

 protected async appSecret(appId: string): Promise<string> {
  if (appId === this.client.getBaseAPI().botId) return process.env.secret ?? '';

  const app = await resolveGuildApp.call(this.client.db.client, this.guild);
  return app?.appId === appId ? app.secret : '';
 }

 protected getToken(userId: string, botId: string): Promise<OauthTokenRow | null> {
  return this.client.db.client.oauthToken.findUnique({
   where: { userId_botId: { userId, botId } },
  });
 }

 protected updateToken(
  userId: string,
  botId: string,
  data: { accessToken: string; expires: number; refreshToken?: string },
 ): Promise<OauthTokenRow> {
  return this.client.db.client.oauthToken.update({
   where: { userId_botId: { userId, botId } },
   data,
  });
 }
}
