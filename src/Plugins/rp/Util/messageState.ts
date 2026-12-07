import type Client from '../../../Classes/Client.js';

import type { RPLayout } from './rpSurface.js';

export interface RPMessageState {
 exec: string;
 cmd: string;
 initial: boolean;
 layout?: RPLayout;
}

const KEY_PREFIX = 'rp:msg:';
const ttlSeconds = 1209600;

export const setMessageState = async function (
 this: Client,
 messageId: string,
 state: RPMessageState,
): Promise<void> {
 await this.cache.cachePub.set(
  `${KEY_PREFIX}${messageId}`,
  JSON.stringify(state),
  'EX',
  ttlSeconds,
 );
};

export const getMessageState = async function (
 this: Client,
 messageId: string,
): Promise<RPMessageState | null> {
 const raw = await this.cache.cachePub.get(`${KEY_PREFIX}${messageId}`);
 return raw ? (JSON.parse(raw) as RPMessageState) : null;
};

export interface RPPickState {
 token: string;
 app: string;
 message: string;
 users: string[];
}

const PICK_PREFIX = 'rp:pick:';
const pickTtlSeconds = 840;

export const setPickState = async function (
 this: Client,
 pickerId: string,
 state: RPPickState,
): Promise<void> {
 await this.cache.cachePub.set(
  `${PICK_PREFIX}${pickerId}`,
  JSON.stringify(state),
  'EX',
  pickTtlSeconds,
 );
};

export const getPickState = async function (
 this: Client,
 pickerId: string,
): Promise<RPPickState | null> {
 const raw = await this.cache.cachePub.get(`${PICK_PREFIX}${pickerId}`);
 return raw ? (JSON.parse(raw) as RPPickState) : null;
};
