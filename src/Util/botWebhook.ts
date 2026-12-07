import { RequestHandlerError, type API } from '@ayako/api';
import type { APIWebhook } from 'discord-api-types/v10';

import constants from '../Classes/Constants.js';

export const isBotWebhook = (
 webhook: Pick<APIWebhook, 'token' | 'application_id'>,
 botId: string,
): boolean => !!webhook.token && webhook.application_id === botId;

export const resolveBotWebhook = async function (
 this: API,
 channelId: string,
 origin: string,
): Promise<{ id: string; token: string } | null> {
 const existing = await this.channels.getWebhooks(channelId, {
  origin,
  reason: 'Resolving bot webhook',
 });

 if (!(existing instanceof RequestHandlerError)) {
  const own = existing.find((webhook) => isBotWebhook(webhook, this.botId));
  if (own?.token) return { id: own.id, token: own.token };
 }

 const created = await this.channels.createWebhook(
  channelId,
  { name: constants.standard.botName },
  { origin, reason: 'Creating bot webhook' },
 );
 if (created instanceof RequestHandlerError || !created.token) return null;
 return { id: created.id, token: created.token };
};
