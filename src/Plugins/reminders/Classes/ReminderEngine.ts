import type { Reminder as ReminderRow } from '@ayako/database';
import {
 armReminder,
 createReminder,
 type ReminderFields,
 parseReminderScheduleKey,
 reminderScheduleKey,
} from '@ayako/utility';

import type Client from '../../../Classes/Client.js';
import { isArmed, stripMarkerPrefix } from '../../../Util/schedule.js';
import type RemindersPlugin from '../Plugin.js';

import Reminder from './Reminder.js';

export default class ReminderEngine {
 plugin: RemindersPlugin;
 client: Client;

 constructor(plugin: RemindersPlugin) {
  this.plugin = plugin;
  this.client = plugin.client;
 }

 arm = async (reminder: ReminderRow) => {
  if (!this.client.cache.scheduleDb) return;

  await armReminder.call(
   this.client.cache.scheduleDb,
   reminder.userId,
   Number(reminder.startTime),
   Number(reminder.endTime),
  );
 };

 schedule = (data: {
  userId: string;
  channelId: string;
  reason: string;
  durationMs: number;
 }): Promise<ReminderFields> =>
  createReminder.call({ db: this.client.db.client, schedule: this.client.cache.scheduleDb }, data);

 fire = (userId: string, startTime: number) => new Reminder(this.plugin, userId, startTime).fire();

 onScheduleExpired = async (rawKey: string) => {
  if (!this.plugin.isEnabled()) return;

  const parsed = parseReminderScheduleKey(stripMarkerPrefix(rawKey));
  if (!parsed) return;

  await this.fire(parsed.userId, parsed.startTime).catch((e: Error) =>
   this.plugin.nonFatalError(e, 'scheduled reminder'),
  );
 };

 reconcile = async () => {
  if (!this.client.cache.scheduleDb) return;

  const rows = await this.client.db.client.reminder.findMany();
  for (const row of rows) {
   if (Number(row.endTime) <= Date.now()) {
    await this.fire(row.userId, Number(row.startTime)).catch((e: Error) =>
     this.plugin.nonFatalError(e, 'reconcile reminder'),
    );
   } else if (
    !(await isArmed.call(this.client, reminderScheduleKey(row.userId, Number(row.startTime))))
   ) {
    await this.arm(row);
   }
  }
 };
}
