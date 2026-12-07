import type { Reminder as ReminderRow } from '@ayako/database';
import { cancelReminder, editReminderReason, type ReminderContext } from '@ayako/utility';
import type {
 APIApplicationCommandInteractionDataSubcommandOption,
 APIChatInputApplicationCommandInteraction,
} from 'discord-api-types/v10';

import type Client from '../../../Classes/Client.js';
import type RemindersPlugin from '../Plugin.js';

export default abstract class DBReminder {
 plugin: RemindersPlugin;
 userId: string;
 startTime: number;
 protected client: Client;

 constructor(plugin: RemindersPlugin, userId: string, startTime: number) {
  this.client = plugin.client;
  this.plugin = plugin;
  this.userId = userId;
  this.startTime = startTime;
 }

 protected get context(): ReminderContext {
  return { db: this.client.db.client, schedule: this.client.cache.scheduleDb };
 }

 get(): Promise<ReminderRow | null> {
  return this.client.db.client.reminder.findFirst({
   where: { userId: this.userId, startTime: this.startTime },
  });
 }

 edit(
  _cmd: APIChatInputApplicationCommandInteraction,
  _sub: APIApplicationCommandInteractionDataSubcommandOption,
  reason: string,
 ): Promise<boolean> {
  return editReminderReason.call(this.context, this.userId, this.startTime, reason);
 }

 delete(_cmd?: APIChatInputApplicationCommandInteraction): Promise<boolean> {
  return cancelReminder.call(this.context, this.userId, this.startTime);
 }
}
