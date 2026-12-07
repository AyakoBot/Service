import { RequestHandlerError } from '@ayako/api';

import constants from '../../../Classes/Constants.js';
import type SettingsPlugin from '../Plugin.js';

export enum SettingsLogAction {
 DesignSent = 'sent',
 DesignEdited = 'edited',
}

export interface SettingsLogEntry {
 action: SettingsLogAction;
 userId: string;
 setting: string;
 channelId: string;
 messageId: string;
}

const CONTEXT = 'settings log';

export const postSettingsLog = async function (
 this: SettingsPlugin,
 guildId: string,
 entry: SettingsLogEntry,
): Promise<void> {
 try {
  const row = await this.client.db.client.settingsLogSetting.findFirst({
   where: { guild: guildId },
  });
  if (!row?.channel) return;

  const t = await this.t(guildId);
  const content = t.log[entry.action]({
   user: `<@${entry.userId}>`,
   feature: this.resolveSchema(entry.setting)?.plugin.name ?? entry.setting,
   channel: `<#${entry.channelId}>`,
   link: constants.formatters.msgURL(guildId, entry.channelId, entry.messageId),
  });

  const api = await this.getAPI(guildId);
  const posted = await api.channels.createMessage(
   row.channel,
   { content, allowed_mentions: { parse: [] } },
   { origin: CONTEXT, reason: 'Recording a Dashboard design send' },
  );
  if (posted instanceof RequestHandlerError) this.nonFatalError(posted, CONTEXT);
 } catch (error) {
  this.nonFatalError(error as Error, CONTEXT);
 }
};
