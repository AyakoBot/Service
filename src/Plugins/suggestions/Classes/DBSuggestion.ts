import {
 SuggestionStatus,
 type Prisma,
 type Suggestion as SuggestionRow,
 type SuggestionSetting,
} from '@ayako/database';
import type {
 APIMessageComponentInteraction,
 APIModalSubmitInteraction,
} from 'discord-api-types/v10';

import type Client from '../../../Classes/Client.js';
import type { UpdateData } from '../../../Types/prisma.js';
import { findModalValue } from '../../../Util/findModalValue.js';
import type { SavedContent } from '../../../Util/savedRef.js';
import type SuggestionsPlugin from '../Plugin.js';
import { toggleVote } from '../Util/votes.js';

/* eslint-disable @typescript-eslint/naming-convention */
export enum SuggestionErrors {
 notFound = 'notFound',
 notEnabled = 'notEnabled',
 cannotSend = 'cannotSend',
 cannotVote = 'cannotVote',
 anonVote = 'anonVote',
 youNoPerms = 'youNoPerms',
 notOwner = 'notOwner',
}
/* eslint-enable @typescript-eslint/naming-convention */

export interface NewSuggestion {
 channel: string;
 author: string;
 content: string;
 media: string[];
 anon: boolean;
 design: SavedContent | null;
}

export default abstract class DBSuggestion {
 plugin: SuggestionsPlugin;
 settings: SuggestionSetting;
 id: string;
 protected client: Client;
 private where: { message: string };

 constructor(plugin: SuggestionsPlugin, messageId: string, settings: SuggestionSetting) {
  this.client = plugin.client;
  this.where = { message: messageId };
  this.plugin = plugin;
  this.settings = settings;
  this.id = messageId;
 }

 get(): Promise<SuggestionRow | null> {
  return this.client.db.client.suggestion.findUnique({ where: this.where });
 }

 update(data: UpdateData<'suggestion'>): Promise<SuggestionRow> {
  return this.client.db.client.suggestion.update({ where: this.where, data });
 }

 async getSuggestion() {
  const row = await this.get();
  if (!row) throw new Error(SuggestionErrors.notFound);
  return row;
 }

 register(data: NewSuggestion): Promise<SuggestionRow> {
  const { design, ...rest } = data;

  return this.client.db.client.suggestion.create({
   data: {
    ...rest,
    guild: this.settings.guild,
    message: this.id,
    design: (design ?? undefined) as Prisma.InputJsonValue | undefined,
   },
  });
 }

 async vote(cmd: APIMessageComponentInteraction, up: boolean) {
  const userId = cmd.member?.user.id;
  if (!userId) throw new Error(SuggestionErrors.youNoPerms);

  const row = await this.getSuggestion();
  return this.update(toggleVote(row.upvoted, row.downvoted, userId, up));
 }

 async banAuthor(_cmd: APIMessageComponentInteraction) {
  const row = await this.getSuggestion();

  if (!this.settings.noSendUsers.includes(row.author)) {
   await this.client.db.client.suggestionSetting.update({
    where: { id: this.settings.id },
    data: { noSendUsers: { push: row.author } },
   });
  }
  return row.author;
 }

 accept(cmd: APIModalSubmitInteraction) {
  return this.decide(
   cmd,
   SuggestionStatus.Accepted,
   this.settings.deleteApproved,
   Number(this.settings.deleteApprovedAfter),
  );
 }

 deny(cmd: APIModalSubmitInteraction) {
  return this.decide(
   cmd,
   SuggestionStatus.Rejected,
   this.settings.deleteDenied,
   Number(this.settings.deleteDeniedAfter),
  );
 }

 private async decide(
  cmd: APIModalSubmitInteraction,
  status: SuggestionStatus,
  deleteAfter: boolean,
  seconds: number,
 ) {
  await this.getSuggestion();

  const row = await this.update({
   status,
   reason: findModalValue(cmd.data.components, 'reason') || null,
   tldr: findModalValue(cmd.data.components, 'tldr') || null,
  });

  if (cmd.message && deleteAfter && seconds > 0) {
   await this.plugin.cleanup.arm(this.settings.guild, cmd.message.channel_id, this.id, seconds);
  }

  return row;
 }
}
