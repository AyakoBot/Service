/* eslint-disable @typescript-eslint/naming-convention */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RequestHandlerError } from '@ayako/api';
import type { RMessage } from '@ayako/utility';
import { DiscordAPIError } from '@discordjs/rest';
import { RESTJSONErrorCodes } from 'discord-api-types/v10';

import { LogType } from './BaseTicketLogger.js';
import DmToChannelTicket from './DmToChannelTicket.js';

const noMutualServer = RESTJSONErrorCodes.CannotSendMessagesToThisUserDueToHavingNoMutualGuilds;

const failed = (code: number) =>
 new RequestHandlerError({ guildId: '1' }, 'failed').setError(
  new DiscordAPIError({ code, message: 'failed' }, code, 403, 'POST', '/', {}),
 );

const staffMessage = (channel_id = '7') =>
 ({ id: '8', channel_id, author_id: '2', content: 'hello' }) as unknown as RMessage;

interface Options {
 dm?: string | null;
 opener?: string | null;
 dmResult?: unknown;
 member?: unknown;
 ban?: unknown;
}

const harness = (options: Options = {}) => {
 const { dm = '5', opener = null, dmResult = { id: '9' }, member = {}, ban = {} } = options;

 const seen = {
  dbDm: dm,
  notices: [] as { channel: string; reply?: string; content?: string }[],
  logs: [] as LogType[],
  posts: [] as (string | undefined)[],
  dms: [] as (string | undefined)[],
  reactions: 0,
  renames: 0,
  surfaces: 0,
  memberLookups: 0,
  banLookups: 0,
  evicted: 0,
  starterUpdates: 0,
  refreshes: 0,
 };

 let current = {
  id: '1',
  user: '9',
  channel: '7',
  dm,
  opener,
  starterDm: '6',
  settings: { guild: '1', botToken: null, sendMessagePrefixes: [] as string[] },
 };

 const api = {
  channels: {
   createMessage: async (
    channel: string,
    body: { content?: string; message_reference?: { message_id: string } },
   ) => {
    seen.notices.push({
     channel,
     reply: body.message_reference?.message_id,
     content: body.content,
    });
    return { id: '10' };
   },
   createDirectMessage: async (_channel: string, body: { content?: string }) => {
    seen.dms.push(body.content);
    return dmResult;
   },
  },
  guilds: {
   getMember: async () => {
    seen.memberLookups += 1;
    return member;
   },
   getMemberBan: async () => {
    seen.banLookups += 1;
    return ban;
   },
  },
 };

 const leavePayload = (content: string) => ({ getAPIPayload: () => ({ content }) });

 const ticket = Object.assign(Object.create(DmToChannelTicket.prototype), {
  id: '1',
  client: {
   db: {
    client: {
     ticket: {
      updateMany: async () => {
       if (seen.dbDm === null) return { count: 0 };
       seen.dbDm = null;
       return { count: 1 };
      },
     },
    },
   },
   cache: {
    members: {
     del: async () => {
      seen.evicted += 1;
     },
    },
   },
  },
  plugin: {
   name: 'Ticketing',
   logger: { logLocation: () => undefined },
   nonFatalError: () => undefined,
   t: async () => ({
    errors: { couldntSendDm: () => 'no dm' },
    leftTicket: () => 'you left',
    ticketLeft: () => 'user left',
   }),
   getAPI: async () => api,
  },
  getTicket: async () => current,
  refreshDbTicket: async () => {
   seen.refreshes += 1;
   current = { ...current, dm: seen.dbDm };
   return current;
  },
  buildMirrorContainer: () => ({ toJSON: () => ({}) }),
  mirrorAuthor: async () => undefined,
  mirrorImage: async () => undefined,
  forwardLabels: async () => undefined,
  claimOnReply: async () => undefined,
  setLastMessage: async () => current,
  react: async () => {
   seen.reactions += 1;
  },
  handleBaseLog: ({ type }: { type: LogType }) => {
   seen.logs.push(type);
  },
  getLeavePayload: async (content: string) => leavePayload(content),
  getLeaveUpdatePayload: () => leavePayload('left'),
  sendMessage: async (payload: ReturnType<typeof leavePayload>) => {
   seen.posts.push(payload.getAPIPayload().content);
  },
  renameLeftChannel: async () => {
   seen.renames += 1;
  },
  refreshSurface: async () => {
   seen.surfaces += 1;
  },
  unpinMessage: async () => undefined,
  editInitialMessage: async () => null,
  updateMessage: async () => {
   seen.starterUpdates += 1;
  },
 }) as DmToChannelTicket;

 return { ticket, seen };
};

describe('staffReply', () => {
 it('marks a delivered message and logs it as sent', async () => {
  const { ticket, seen } = harness();

  await ticket.staffReply(staffMessage());

  assert.equal(seen.reactions, 1);
  assert.deepEqual(seen.notices, []);
  assert.deepEqual(seen.logs, [LogType.MessageSent]);
  assert.equal(seen.dbDm, '5');
 });

 it('tells staff where they wrote it when Discord refuses the DM', async () => {
  const dmResult = failed(RESTJSONErrorCodes.CannotSendMessagesToThisUser);
  const { ticket, seen } = harness({ dmResult });

  await ticket.staffReply(staffMessage('77'));

  assert.deepEqual(seen.notices, [{ channel: '77', reply: '8', content: 'no dm' }]);
  assert.equal(seen.reactions, 0);
 });

 it('logs a refused message as internal, because the user never got it', async () => {
  const dmResult = failed(RESTJSONErrorCodes.CannotSendMessagesToThisUser);
  const { ticket, seen } = harness({ dmResult });

  await ticket.staffReply(staffMessage());

  assert.deepEqual(seen.logs, [LogType.MessageInternal]);
 });

 it('keeps the ticket when the DM fails for any other reason', async () => {
  const dmResult = failed(RESTJSONErrorCodes.CannotSendMessagesToThisUser);
  const { ticket, seen } = harness({ dmResult });

  await ticket.staffReply(staffMessage());

  assert.equal(seen.dbDm, '5');
  assert.deepEqual(seen.posts, []);
  assert.equal(seen.renames, 0);
 });

 it('declares the ticket left and still tells staff when no server is shared', async () => {
  const { ticket, seen } = harness({ dmResult: failed(noMutualServer) });

  await ticket.staffReply(staffMessage());

  assert.equal(seen.dbDm, null);
  assert.deepEqual(seen.posts, ['user left']);
  assert.equal(seen.renames, 1);
  assert.equal(seen.surfaces, 1);
  assert.ok(seen.logs.includes(LogType.TicketLeft));
  assert.deepEqual(seen.notices, [{ channel: '7', reply: '8', content: 'no dm' }]);
 });

 it('stays quiet on a ticket with no DM left, and logs the message as internal', async () => {
  const { ticket, seen } = harness({ dm: null });

  await ticket.staffReply(staffMessage());

  assert.deepEqual(seen.notices, []);
  assert.deepEqual(seen.dms, []);
  assert.equal(seen.reactions, 0);
  assert.deepEqual(seen.logs, [LogType.MessageInternal]);
 });
});

describe('markLeft', () => {
 it('runs once when a second attempt finds the ticket already left', async () => {
  const { ticket, seen } = harness();

  await ticket.markLeft();
  await ticket.markLeft();

  assert.deepEqual(seen.posts, ['user left']);
  assert.equal(seen.renames, 1);
 });

 it('does nothing when another instance already released the DM', async () => {
  const { ticket, seen } = harness();
  seen.dbDm = null;

  await ticket.markLeft();

  assert.deepEqual(seen.posts, []);
  assert.equal(seen.renames, 0);
 });
});

describe('setDbEntryLeft', () => {
 it('reloads the ticket even when there is no DM to release', async () => {
  const { ticket, seen } = harness({ dm: null });

  assert.equal(await ticket.setDbEntryLeft(), false);
  assert.equal(seen.refreshes, 1);
 });
});

describe('releaseIfUserLeft', () => {
 const gone = {
  member: failed(RESTJSONErrorCodes.UnknownMember),
  ban: failed(RESTJSONErrorCodes.UnknownBan),
 };

 it('keeps the ticket of a current member without looking for a ban', async () => {
  const { ticket, seen } = harness();

  assert.equal(await ticket.releaseIfUserLeft(), false);
  assert.equal(seen.banLookups, 0);
  assert.equal(seen.dbDm, '5');
 });

 it('releases a user who is neither a member nor banned', async () => {
  const { ticket, seen } = harness(gone);

  assert.equal(await ticket.releaseIfUserLeft(), true);
  assert.equal(seen.dbDm, null);
  assert.deepEqual(seen.posts, ['user left']);
  assert.deepEqual(seen.dms, ['you left']);
 });

 it('forgets the cached member, so intake cannot reopen a ticket from it', async () => {
  const { ticket, seen } = harness(gone);

  await ticket.releaseIfUserLeft();

  assert.equal(seen.evicted, 1);
 });

 it('keeps the ticket of a banned user', async () => {
  const { ticket, seen } = harness({ member: gone.member, ban: {} });

  assert.equal(await ticket.releaseIfUserLeft(), false);
  assert.equal(seen.dbDm, '5');
 });

 it('releases the user when the bot is not allowed to read bans', async () => {
  const ban = failed(RESTJSONErrorCodes.MissingPermissions);
  const { ticket, seen } = harness({ member: gone.member, ban });

  assert.equal(await ticket.releaseIfUserLeft(), true);
  assert.equal(seen.dbDm, null);
 });

 it('keeps the ticket when the member lookup cannot answer', async () => {
  const member = failed(RESTJSONErrorCodes.MissingAccess);
  const { ticket, seen } = harness({ member });

  assert.equal(await ticket.releaseIfUserLeft(), false);
  assert.equal(seen.banLookups, 0);
  assert.equal(seen.dbDm, '5');
 });

 it('never checks a ticket staff opened', async () => {
  const { ticket, seen } = harness({ ...gone, opener: '2' });

  assert.equal(await ticket.releaseIfUserLeft(), false);
  assert.equal(seen.memberLookups, 0);
 });

 it('skips a ticket with no DM left', async () => {
  const { ticket, seen } = harness({ ...gone, dm: null });

  assert.equal(await ticket.releaseIfUserLeft(), false);
  assert.equal(seen.memberLookups, 0);
 });
});

describe('leaveSure', () => {
 it('finishes leaving when the goodbye DM is refused', async () => {
  const { ticket, seen } = harness({ dmResult: failed(noMutualServer) });

  await ticket.leaveSure({} as Parameters<DmToChannelTicket['leaveSure']>[0]);

  assert.equal(seen.starterUpdates, 1);
  assert.equal(seen.dbDm, null);
  assert.deepEqual(seen.posts, ['user left']);
 });
});
