import { type API as CustomAPI, RequestHandlerError } from '@ayako/api';
import type { Suggestion as SuggestionRow, SuggestionSetting } from '@ayako/database';
import { ActionRowBuilder, TextInputBuilder } from '@discordjs/builders';
import { PermissionFlagsBits, TextInputStyle } from '@discordjs/core';
import {
 ApplicationCommandOptionType,
 ComponentType,
 MessageFlags,
 RESTJSONErrorCodes,
 type APIChatInputApplicationCommandInteraction,
 type APIInteractionGuildMember,
 type APIMessage,
 type APIMessageComponentInteraction,
 type APIModalSubmitInteraction,
 type RESTPostAPIChannelMessageJSONBody,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import constants from '../../../Classes/Constants.js';
import { Colors } from '../../../Types/index.js';
import type { ActionCard } from '../../../Util/dashboardAccess.js';
import ephemeralNote from '../../../Util/ephemeralNote.js';
import getUser from '../../../Util/getUser.js';
import { designRefs, resolveSavedContent, type SavedContent } from '../../../Util/savedRef.js';
import { isErrorCode, type Sentinel } from '../../../Util/sentinel.js';
import { BridgeError } from '../../settings/Util/bridgeGuard.js';
import type SuggestionsPlugin from '../Plugin.js';
import render, { designOf, viewOf } from '../Util/render.js';
import type { SuggestionSurface } from '../Util/surface.js';

import DBSuggestion, { SuggestionErrors } from './DBSuggestion.js';
import { SuggestionsRoute } from './Routes.js';
import { designColumns } from './settingsSchema.js';

const origin = 'Suggestions';
const contentLimit = 2000;
const cardValueLimit = 300;

enum AuthorNotice {
 Posted = 'posted',
 Accepted = 'accepted',
 Rejected = 'rejected',
}

export const DashboardSuggestionGuild = '669893888856817665';

type PostableSetting = SuggestionSetting & { channel: string };

export interface DashboardSuggestionArgs {
 authorId: string;
 content: string;
 pluginName: string;
}

interface Publication {
 authorId: string;
 content: string;
 media: string[];
 reason: string;
}

interface Prepared {
 design: SavedContent | null;
 body: RESTPostAPIChannelMessageJSONBody;
}

const cut = (text: string, limit: number) => text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');

const cannotSend = (settings: SuggestionSetting, userId: string, roles: string[]) =>
 settings.noSendUsers.includes(userId) || settings.noSendRoles.some((r) => roles.includes(r));

const withPings = (
 surface: SuggestionSurface,
 settings: SuggestionSetting,
): RESTPostAPIChannelMessageJSONBody => {
 const pings = [
  ...settings.pingRoles.map((r) => `<@&${r}>`),
  ...settings.pingUsers.map((u) => `<@${u}>`),
 ].join(' ');
 const mentions = { allowed_mentions: { roles: settings.pingRoles, users: settings.pingUsers } };

 if (surface.flags === MessageFlags.IsComponentsV2) {
  return {
   ...mentions,
   flags: surface.flags,
   components: [
    ...(pings ? [{ type: ComponentType.TextDisplay as const, content: pings }] : []),
    ...surface.components,
   ],
  };
 }

 return {
  ...mentions,
  ...(pings ? { content: pings } : {}),
  embeds: surface.embeds,
  components: surface.components,
 } as RESTPostAPIChannelMessageJSONBody;
};

export default class Suggestion extends DBSuggestion {
 static imageOptions = Array.from({ length: 5 }, (_, i) => `image-${i}`);

 static async post(plugin: SuggestionsPlugin, cmd: APIChatInputApplicationCommandInteraction) {
  const guildId = cmd.guild_id;
  const userId = cmd.member?.user.id;
  if (!guildId || !userId) return;

  const t = await plugin.t(guildId);

  const settings = await Suggestion.findPostable(plugin, guildId);
  if (!settings) throw new Error(SuggestionErrors.notEnabled);

  if (cannotSend(settings, userId, cmd.member?.roles ?? [])) {
   throw new Error(SuggestionErrors.cannotSend);
  }

  const content = Suggestion.getStringValue(cmd, 'content');
  if (!content) return;

  const media = Suggestion.getImageLinks(cmd);
  const api = await plugin.getAPI(guildId, settings.botToken);

  const message = await Suggestion.publish(plugin, settings, api, {
   authorId: userId,
   content,
   media,
   reason: t.suggestion.reason({ user: cmd.member?.user.username ?? '' }),
  });

  if (message instanceof RequestHandlerError) {
   new MessagePayload(plugin.client, { origin, reason: 'Suggestion could not be posted' })
    .setContent(t.errors.missingPerms())
    .setFlags(MessageFlags.Ephemeral)
    .setFiles([{ name: 'suggestion.txt', data: Buffer.from(content) }])
    .reply(cmd);
   return;
  }

  ephemeralNote.call(plugin, cmd, t.suggestion.sent());
 }

 static async checkForDashboard(
  plugin: SuggestionsPlugin,
  args: DashboardSuggestionArgs,
 ): Promise<ActionCard> {
  const { settings, t, text, name } = await Suggestion.assertDashboardAuthor(plugin, args);

  return {
   title: t.dashboard.title(),
   rows: [
    { label: t.base.t.About(), value: name },
    { label: t.suggestion.title(), value: cut(text, cardValueLimit) },
   ],
   consequences: [
    t.dashboard.posted(),
    settings.anonSuggestion ? t.dashboard.anonymous() : t.dashboard.author(),
    ...(settings.dmAuthor ? [t.dashboard.dm()] : []),
   ],
   channels: [],
  };
 }

 static async fileForDashboard(
  plugin: SuggestionsPlugin,
  args: DashboardSuggestionArgs,
 ): Promise<{ messageId: string }> {
  const draft = Suggestion.prepareForDashboard(plugin, args);
  const { settings, api, publication, prepared } = await draft.catch((error: unknown) =>
   Suggestion.tryAgain(plugin, error),
  );

  const message = await Suggestion.send(plugin, settings, api, publication, prepared);
  if (message instanceof RequestHandlerError) throw new BridgeError(502, 'Could not post');

  return { messageId: message.id };
 }

 private static async prepareForDashboard(
  plugin: SuggestionsPlugin,
  args: DashboardSuggestionArgs,
 ) {
  const { settings, api, t, text, name } = await Suggestion.assertDashboardAuthor(plugin, args);

  await plugin.client.emojis.ensure(api);
  const user = await getUser.call(plugin.client, args.authorId);
  const username = user && !(user instanceof RequestHandlerError) ? user.username : args.authorId;

  const publication: Publication = {
   authorId: args.authorId,
   content: t.suggestion.dashboard({ plugin: name, content: text }),
   media: [],
   reason: t.suggestion.reason({ user: username }),
  };

  return {
   settings,
   api,
   publication,
   prepared: await Suggestion.prepare(plugin, settings, api, publication),
  };
 }

 private static async tryAgain(plugin: SuggestionsPlugin, error: unknown): Promise<never> {
  if (error instanceof BridgeError) throw error;

  plugin.nonFatalError(error as Error, 'suggestions.fileForDashboard');
  const t = await Suggestion.dashboardT(plugin);
  throw new BridgeError(422, 'Try again', undefined, t.base.t.refusals.tryAgain());
 }

 private static dashboardT(plugin: SuggestionsPlugin) {
  return plugin.t(DashboardSuggestionGuild).catch(() => plugin.t(null));
 }

 private static async assertDashboardAuthor(
  plugin: SuggestionsPlugin,
  args: DashboardSuggestionArgs,
 ) {
  const text = typeof args.content === 'string' ? args.content.trim() : '';
  const name = typeof args.pluginName === 'string' ? args.pluginName.trim() : '';
  if (!text || text.length > 1000) throw new BridgeError(422, 'Invalid content');
  if (!name || name.length > 100) throw new BridgeError(422, 'Invalid plugin name');

  const t = await Suggestion.dashboardT(plugin);
  const off = () => new BridgeError(404, 'Suggestions are off', undefined, t.dashboard.off());
  if (!plugin.isLiveFor(DashboardSuggestionGuild)) throw off();

  const settings = await Suggestion.findPostable(plugin, DashboardSuggestionGuild);
  if (!settings) throw off();

  const api = await plugin.getAPI(DashboardSuggestionGuild, settings.botToken);
  const member = await api.guilds.getMember(DashboardSuggestionGuild, args.authorId, {
   origin,
   reason: 'Checking the suggestion author',
  });
  if (member instanceof RequestHandlerError) {
   throw isErrorCode(member, RESTJSONErrorCodes.UnknownMember)
    ? new BridgeError(404, 'Not a member', undefined, t.dashboard.notMember())
    : new BridgeError(422, 'Try again', undefined, t.base.t.refusals.tryAgain());
  }
  if (cannotSend(settings, args.authorId, member.roles)) {
   throw new BridgeError(403, 'Cannot send', undefined, t.errors.cannotSend());
  }

  return { settings, api, t, text, name };
 }

 private static async findPostable(
  plugin: SuggestionsPlugin,
  guildId: string,
 ): Promise<PostableSetting | null> {
  const settings = await plugin.client.db.client.suggestionSetting.findFirst({
   where: { guild: guildId, active: true, channel: { not: null } },
  });
  return settings?.channel ? { ...settings, channel: settings.channel } : null;
 }

 private static async publish(
  plugin: SuggestionsPlugin,
  settings: PostableSetting,
  api: CustomAPI,
  publication: Publication,
 ): Promise<APIMessage | Sentinel> {
  const prepared = await Suggestion.prepare(plugin, settings, api, publication);
  return Suggestion.send(plugin, settings, api, publication, prepared);
 }

 private static async prepare(
  plugin: SuggestionsPlugin,
  settings: PostableSetting,
  api: CustomAPI,
  { authorId, content, media }: Publication,
 ): Promise<Prepared> {
  const design = await resolveSavedContent.call(
   plugin.client,
   settings.guild,
   designRefs(settings, designColumns),
  );

  const surface = await render.call(plugin, settings.guild, plugin.client.emojis.for(api), {
   author: authorId,
   authorName: null,
   anon: settings.anonSuggestion,
   content,
   media,
   upvotes: 0,
   downvotes: 0,
   verdict: null,
  }, design);

  return { design, body: withPings(surface, settings) };
 }

 private static async send(
  plugin: SuggestionsPlugin,
  settings: PostableSetting,
  api: CustomAPI,
  { authorId, content, media, reason }: Publication,
  { design, body }: Prepared,
 ): Promise<APIMessage | Sentinel> {
  const message = await api.channels.createMessage(settings.channel, body, { origin, reason });
  if (message instanceof RequestHandlerError) return message;

  const suggestion = new Suggestion(plugin, message.id, settings);
  const row = await suggestion.register({
   channel: settings.channel,
   author: authorId,
   content,
   media,
   anon: settings.anonSuggestion,
   design,
  });
  void suggestion.notifyAuthor(row, AuthorNotice.Posted);
  return message;
 }

 private static getStringValue(cmd: APIChatInputApplicationCommandInteraction, name: string) {
  return (cmd.data.options ?? [])
   .filter((o) => o.type === ApplicationCommandOptionType.String)
   .find((o) => o.name === name)?.value as string | undefined;
 }

 private static isHttpUrl(u: string) {
  try {
   return ['http:', 'https:'].includes(new URL(u).protocol);
  } catch {
   return false;
  }
 }

 private static getImageLinks(cmd: APIChatInputApplicationCommandInteraction) {
  return Suggestion.imageOptions
   .map((name) => Suggestion.getStringValue(cmd, name))
   .filter((u): u is string => !!u)
   .filter((u) => Suggestion.isHttpUrl(u));
 }

 canModerate(member: APIInteractionGuildMember | undefined) {
  if (this.settings.approverRoles.length) {
   return this.settings.approverRoles.some((r) => member?.roles.includes(r) ?? false);
  }
  return (BigInt(member?.permissions ?? '0') & PermissionFlagsBits.ManageGuild) !== 0n;
 }

 private t() {
  return this.plugin.t(this.settings.guild);
 }

 private async notifyAuthor(
  row: Pick<SuggestionRow, 'author' | 'channel' | 'reason'>,
  notice: AuthorNotice,
 ) {
  if (!this.settings.dmAuthor) return;

  try {
   const t = await this.t();
   const content = [
    t.dm[notice]({
     link: constants.formatters.msgURL(this.settings.guild, row.channel, this.id),
    }),
    row.reason && `${t.base.t.Reason()}: ${row.reason}`,
   ]
    .filter(Boolean)
    .join('\n');

   const api = await this.plugin.getAPI(this.settings.guild, this.settings.botToken);
   const meta = { origin, reason: 'Notifying the suggestion author' };
   const dm = await api.users.createDM(row.author, meta);
   if (dm instanceof RequestHandlerError) return;

   await api.channels.createDirectMessage(
    dm.id,
    { content: cut(content, contentLimit), allowed_mentions: { parse: [] } },
    meta,
   );
  } catch (error) {
   this.plugin.nonFatalError(error as Error, 'suggestions.notifyAuthor');
  }
 }

 private async refresh(
  cmd: APIMessageComponentInteraction | APIModalSubmitInteraction,
  row: SuggestionRow,
 ) {
  const override = await this.plugin.getAPI(this.settings.guild, this.settings.botToken);
  const api =
   override.botId === cmd.application_id ? override : await this.plugin.getInteractionAPI(cmd);
  const surface = await render.call(
   this.plugin,
   this.settings.guild,
   this.client.emojis.for(api),
   viewOf(row),
   designOf(row),
  );

  const payload = new MessagePayload(this.client, { origin, reason: 'Updating suggestion' })
   .setFlags(surface.flags)
   .setComponents(surface.components);

  await (surface.embeds.length ? payload.setEmbeds(surface.embeds) : payload).update(cmd);
 }

 async vote(cmd: APIMessageComponentInteraction, up: boolean): Promise<SuggestionRow> {
  const { member } = cmd;
  if (
   this.settings.noVoteUsers.includes(member?.user.id ?? '') ||
   this.settings.noVoteRoles.some((r) => member?.roles.includes(r))
  ) {
   throw new Error(SuggestionErrors.cannotVote);
  }

  const updated = await super.vote(cmd, up);
  await this.refresh(cmd, updated);

  return updated;
 }

 async showVotes(cmd: APIMessageComponentInteraction) {
  if (this.settings.anonVote) throw new Error(SuggestionErrors.anonVote);

  const row = await super.get();
  const t = await this.t();

  const none = t.base.t.None();
  const mentions = (ids: string[]) =>
   (ids.length ? ids.map((id) => `<@${id}>`).join(', ') : none);

  new MessagePayload(this.client, { origin, reason: 'Viewing suggestion votes' })
   .setEmbeds([
    {
     color: Colors.Success,
     author: { name: t.suggestion.upvotes() },
     description: mentions(row?.upvoted ?? []),
    },
    {
     color: Colors.Danger,
     author: { name: t.suggestion.downvotes() },
     description: mentions(row?.downvoted ?? []),
    },
   ])
   .setFlags(MessageFlags.Ephemeral)
   .reply(cmd);
 }

 async banAuthor(cmd: APIMessageComponentInteraction) {
  if (!this.canModerate(cmd.member)) throw new Error(SuggestionErrors.youNoPerms);

  const author = await super.banAuthor(cmd);

  const t = await this.t();
  ephemeralNote.call(this.plugin, cmd, t.suggestion.banned({ user: `<@${author}>` }));
  return author;
 }

 async remove(cmd: APIMessageComponentInteraction) {
  const row = await super.get();
  if (row?.author !== cmd.member?.user.id && !this.canModerate(cmd.member)) {
   throw new Error(SuggestionErrors.notOwner);
  }

  await this.client.getBaseAPI().interactions.deferMessageUpdate(cmd.id, cmd.token, undefined, {
   origin,
   reason: 'Deleting suggestion',
  });
  await this.plugin.cleanup.del(this.settings.guild, cmd.message.channel_id, cmd.message.id);
 }

 async openVerdictModal(cmd: APIMessageComponentInteraction, accept: boolean) {
  await super.getSuggestion();
  if (!this.canModerate(cmd.member)) throw new Error(SuggestionErrors.youNoPerms);

  const t = await this.t();
  const optional = `(${t.base.t.optional()})`;

  await this.client.getBaseAPI().interactions.createModal(
   cmd.id,
   cmd.token,
   {
    custom_id: this.plugin.getRoute(
     accept ? SuggestionsRoute.AcceptModal : SuggestionsRoute.RejectModal,
    ),
    title: t.base.t.Reason(),
    components: [
     new ActionRowBuilder<TextInputBuilder>()
      .addComponents(
       new TextInputBuilder()
        .setCustomId('reason')
        .setLabel(t.base.t.Reason())
        .setPlaceholder(optional)
        .setStyle(TextInputStyle.Paragraph)
        .setMaxLength(2000)
        .setRequired(false),
      )
      .toJSON(),
     new ActionRowBuilder<TextInputBuilder>()
      .addComponents(
       new TextInputBuilder()
        .setCustomId('tldr')
        .setLabel(t.suggestion.tldr())
        .setPlaceholder(optional)
        .setStyle(TextInputStyle.Short)
        .setMaxLength(256)
        .setRequired(false),
      )
      .toJSON(),
    ],
   },
   { origin, reason: 'Opening verdict modal' },
  );
 }

 async accept(cmd: APIModalSubmitInteraction): Promise<SuggestionRow> {
  if (!this.canModerate(cmd.member)) throw new Error(SuggestionErrors.youNoPerms);

  const row = await super.accept(cmd);
  await this.refresh(cmd, row);
  await this.notifyAuthor(row, AuthorNotice.Accepted);
  return row;
 }

 async deny(cmd: APIModalSubmitInteraction): Promise<SuggestionRow> {
  if (!this.canModerate(cmd.member)) throw new Error(SuggestionErrors.youNoPerms);

  const row = await super.deny(cmd);
  await this.refresh(cmd, row);
  await this.notifyAuthor(row, AuthorNotice.Rejected);
  return row;
 }
}
