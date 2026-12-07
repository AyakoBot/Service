import { RequestHandlerError } from '@ayako/api';

import {
 assertDashboardAccess,
 resolveChannel,
 type ActionCard,
 type ActionResult,
} from '../../../Util/dashboardAccess.js';
import getUser from '../../../Util/getUser.js';
import { BridgeError } from '../../settings/Util/bridgeGuard.js';
import { GreetingKind } from '../Classes/Enums.js';
import type WelcomePlugin from '../Plugin.js';
import type { WelcomeTranslator } from '../Plugin.js';

import { assertKind } from './gifImport.js';
import sendGreeting from './sendWelcome.js';
import { getGreetingConfig } from './welcomeConfig.js';

const VALUE_LIMIT = 300;

const titles: Record<GreetingKind, (t: WelcomeTranslator) => string> = {
 [GreetingKind.Welcome]: (t) => t.settings.actions.testWelcome(),
 [GreetingKind.Goodbye]: (t) => t.settings.actions.testGoodbye(),
};

const idRows = (label: string, ids: string[]) =>
 ids
  .reduce<string[]>((lines, id) => {
   const last = lines.at(-1);
   if (last && last.length + id.length + 2 <= VALUE_LIMIT) lines.splice(-1, 1, `${last}, ${id}`);
   else lines.push(id);
   return lines;
  }, [])
  .map((value) => ({ label, value }));

const prepareTest = async function (
 this: WelcomePlugin,
 guildId: string,
 userId: string,
 kind: GreetingKind,
) {
 assertKind(kind);
 await assertDashboardAccess.call(this, guildId, userId);

 const t = await this.t(guildId);
 const row = await this.client.db.client.welcomeSetting.findUnique({ where: { id: guildId } });
 const config = row ? getGreetingConfig(row, kind) : null;
 if (!config?.channel) {
  throw new BridgeError(409, 'No channel', undefined, t.testGreeting.noChannel());
 }
 await resolveChannel.call(this, guildId, config.channel);

 const card: ActionCard = {
  title: titles[kind](t),
  rows: [
   { label: t.testGreeting.greeting(), value: t.settings.groups[kind]() },
   { label: t.base.t.Channel(), value: config.channel },
   ...idRows(t.settings.fields.pingRoles(), config.pingRoles),
   ...idRows(t.settings.fields.pingUsers(), config.pingUsers),
  ],
  consequences: [
   t.testGreeting.posted[kind](),
   ...(config.pingRoles.length ? [t.testGreeting.rolesPinged()] : []),
   ...(config.pingUsers.length ? [t.testGreeting.usersPinged()] : []),
   ...(config.pingJoin ? [t.testGreeting.youPinged()] : []),
  ],
  channels: [config.channel],
 };

 return { t, card };
};

export const checkTestGreeting = async function (
 this: WelcomePlugin,
 guildId: string,
 userId: string,
 kind: GreetingKind,
): Promise<ActionCard> {
 return (await prepareTest.call(this, guildId, userId, kind)).card;
};

export const runTestGreeting = async function (
 this: WelcomePlugin,
 guildId: string,
 userId: string,
 kind: GreetingKind,
): Promise<ActionResult> {
 const { t } = await prepareTest.call(this, guildId, userId, kind);

 const user = await getUser.call(this.client, userId);
 if (!user || user instanceof RequestHandlerError) {
  throw new BridgeError(422, 'Try again', undefined, t.base.t.refusals.tryAgain());
 }

 if (!(await sendGreeting.call(this, kind, guildId, user, true))) {
  throw new BridgeError(502, 'Could not post', undefined, t.testGreeting.failed());
 }

 return { result: { sent: true }, summary: t.settings.test.sent() };
};
