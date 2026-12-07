/* eslint-disable @typescript-eslint/naming-convention */
import { RequestHandlerError } from '@ayako/api';
import { GifSize } from '@ayako/database';
import { allowedRPTargets, rpCommandFamily } from '@ayako/utility';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 StringSelectMenuBuilder,
 StringSelectMenuOptionBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import { type GatewayDispatchEvents } from '@discordjs/core';
import {
 ApplicationCommandOptionType,
 ButtonStyle,
 MessageFlags,
 type APIApplicationCommandInteractionDataOption,
 type APIChatInputApplicationCommandInteraction,
 type APIContainerComponent,
 type APIInteraction,
 type APIMessage,
 type APIMessageComponentInteraction,
 type APIMessageTopLevelComponent,
 type APIUser,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import type { ExtractPayload } from '../../../Types/gateway.js';
import { getSubcommand } from '../../../Util/interactionOptions.js';
import interpolate from '../../../Util/interpolate.js';
import { hasGifPlaceholder, unfilledMediaSlot } from '../../../Util/mediaSlots.js';
import { memberCountVars } from '../../../Util/memberCounts.js';
import { memberVars, serverVars } from '../../../Util/placeholderVars.js';
import { designRefs, resolveSavedContent, type SavedContent } from '../../../Util/savedRef.js';
import {
 ACTIONS_COMMAND_PREFIX,
 interactions,
 pickableCommands,
 RPMood,
 type RPCommand,
} from '../Constants/interactions.js';
import type RPPlugin from '../Plugin.js';
import { designColumns } from '../Plugin.js';
import {
 getMessageState,
 getPickState,
 setMessageState,
 setPickState,
 type RPMessageState,
 type RPPickState,
} from '../Util/messageState.js';
import { EVERYONE, packUserId, unpackUserId } from '../Util/packUsers.js';
import {
 formatForNew,
 formatOfMessage,
 previousLinks,
 renderSurface,
 type RPDesign,
 type RPLayout,
 type RPLink,
 type RPPrevious,
 type RPReplyRow,
 type RPSurface,
} from '../Util/rpSurface.js';
import sendTransientError from '../Util/sendTransientError.js';

import type { GifResult } from './GifCache.js';
import { RPRoute } from './Routes.js';

type RPTranslator = Awaited<ReturnType<RPPlugin['t']>>;
type RPPhrase = (vars: { author: string; targets?: string }) => string;
type ChainMessage = Pick<
 APIMessage,
 'id' | 'components' | 'interaction_metadata' | 'flags' | 'embeds'
>;

interface RPEntryTranslator {
 self: RPPhrase;
 noOne?: RPPhrase;
 request?: RPPhrase;
 others?: RPPhrase;
 one?: RPPhrase;
 many?: RPPhrase;
 counted?: () => string;
 buttons?: Record<string, () => string>;
}

interface RPSettingView {
 legacy: boolean;
 editReplies: boolean;
 gifSize: GifSize;
 template: SavedContent | null;
}

interface RPSubject {
 guildId: string | undefined;
 author: APIUser | undefined;
 desc: string;
 text: string;
 targets: string;
 count: string;
}

interface RPChain {
 surface: RPSurface;
 responderIds: string[];
 setting: RPSettingView;
}

const inFlight = new Set<string>();
const lockWaitMs = 500;
const mentionChunkSize = 6;
const chunkThreshold = 7;
const atLimitCount = 8;
const customIdBudget = 100;
const userOptionNames = ['user', 'user-0', 'user-1', 'user-2', 'user-3', 'user-4', 'user-5'];
const original = '@original';
const pickDebug = { origin: 'RPEngine.picker', reason: 'RP reply picker' };

const wait = (ms: number): Promise<void> =>
 new Promise((resolve) => {
  setTimeout(resolve, ms);
 });

const chunk = <T>(items: T[], size: number): T[][] =>
 Array.from({ length: Math.ceil(items.length / size) }, (_value, index) =>
  items.slice(index * size, index * size + size),
 );

const formatMentionList = (ids: string[], andWord: string): string => {
 const mentions = [...new Set(ids)].map((id) => `<@${id}>`);
 if (!mentions.length) return '';
 if (mentions.length === 1) return mentions[0];
 return `${mentions.slice(0, -1).join(', ')} ${andWord} ${mentions[mentions.length - 1]}`;
};

const translatorEntry = (t: RPTranslator, name: string): RPEntryTranslator =>
 (t.interactions as unknown as Record<string, RPEntryTranslator>)[name];

const capPackedTargets = (packed: string[], prefixLength: number): string[] => {
 const out: string[] = [];
 let length = prefixLength;

 packed.forEach((id) => {
  const next = 1 + id.length;
  if (length + next > customIdBudget) return;
  out.push(id);
  length += next;
 });

 return out;
};

const withLayout = (layout: RPLayout | null) => (layout ? { layout } : {});

const toLink = (text: string, gif: GifResult): RPLink => ({
 text,
 source: gif.animeName ?? null,
 gif: gif.url ?? null,
});

const isTargeted = (packedUsers: string[], userId: string): boolean =>
 packedUsers[0] === EVERYONE || packedUsers.includes(packUserId(userId));

export default class RPEngine {
 plugin: RPPlugin;

 constructor(plugin: RPPlugin) {
  this.plugin = plugin;
 }

 handleCommand = async (cmd: APIChatInputApplicationCommandInteraction): Promise<void> => {
  const { authorId, targetIds, text, otherText, commandName } = this.parseSlash(cmd);
  const entry = interactions.find((c) => c.name === commandName);
  if (!entry) return;

  const guildId = cmd.guild_id;
  const t = await this.plugin.t(guildId ?? null);
  const setting = await this.getSetting(guildId);
  const filtered = await this.filterBlocked(targetIds, authorId, commandName);
  const lan = translatorEntry(t, commandName);
  const desc = this.buildDesc(authorId, filtered, lan, t.base.t.and(), false, setting.legacy);

  if (!desc || (entry.reqUser && !filtered.length)) {
   await this.ephemeralReply(cmd, t.errors.cantRP());
   return;
  }

  const gif = await this.plugin.gifs.get(commandName);
  const targets = formatMentionList(filtered, t.base.t.and());
  const surface = await this.freshSurface({
   block: this.assembleDescBlock(desc, otherText, text),
   gif,
   setting,
   t,
   entry,
   lan,
   packedTargets: filtered.length ? filtered.map(packUserId) : [EVERYONE],
   request: this.isRequest(desc, lan, authorId),
   mention: targets,
   subject: {
    guildId,
    author: cmd.member?.user ?? cmd.user,
    desc,
    text,
    targets,
    count: await this.countLine(entry, authorId, filtered, t),
   },
  });

  await this.surfacePayload(surface, 'RPEngine.handleCommand', 'RP action command')
   .setAllowedMentionsUsers(filtered)
   .reply(cmd);

  await this.storeReplyState(cmd, authorId, commandName, true, surface.layout);
 };

 handleReact = async (
  cmd: APIMessageComponentInteraction,
  commandName: string,
  packedUsers: string[],
 ): Promise<void> => {
  const guildId = cmd.guild_id;
  const t = await this.plugin.t(guildId ?? null);
  const authorId = cmd.member?.user.id ?? cmd.user?.id ?? '';

  if (!isTargeted(packedUsers, authorId)) {
   await this.ephemeralReply(cmd, t.errors.notYours());
   return;
  }

  await this.locked(cmd.message.id, () =>
   this.respondComponent(cmd, commandName, packedUsers, authorId, t, guildId),
  );
 };

 handleMore = async (cmd: APIMessageComponentInteraction, packedUsers: string[]): Promise<void> => {
  const t = await this.plugin.t(cmd.guild_id ?? null);
  const authorId = cmd.member?.user.id ?? cmd.user?.id ?? '';

  if (!isTargeted(packedUsers, authorId)) {
   await this.ephemeralReply(cmd, t.errors.notYours());
   return;
  }

  const base = this.plugin.client.getBaseAPI();
  await base.interactions.deferMessageUpdate(cmd.id, cmd.token, undefined, pickDebug);

  const exec = await this.resolveComponentExec(cmd.message);
  const api = await this.plugin.getInteractionAPI(cmd);
  const created = await api.interactions.followUp(
   cmd.token,
   {
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
    components: [this.buildPicker(t, exec)],
   },
   pickDebug,
  );
  if (created instanceof RequestHandlerError) return;

  await setPickState.call(this.plugin.client, created.id, {
   token: cmd.token,
   app: cmd.application_id,
   message: cmd.message.id,
   users: packedUsers,
  });
 };

 handlePick = async (cmd: APIMessageComponentInteraction, commandName: string): Promise<void> => {
  const t = await this.plugin.t(cmd.guild_id ?? null);
  const state = await getPickState.call(this.plugin.client, cmd.message.id);

  if (!state) {
   await this.ephemeralReply(cmd, t.picker.expired());
   return;
  }

  await this.plugin.client
   .getBaseAPI()
   .interactions.deferMessageUpdate(cmd.id, cmd.token, undefined, pickDebug);

  const authorId = cmd.member?.user.id ?? cmd.user?.id ?? '';
  await this.locked(state.message, () => this.respondPick(cmd, state, commandName, authorId, t));
 };

 handleMessage = async (
  msg: ExtractPayload<GatewayDispatchEvents.MessageCreate>,
  commandName: string,
  text: string,
 ): Promise<void> => {
  const guildId = msg.guild_id;
  if (!guildId) return;

  const entry = interactions.find((c) => c.name === commandName);
  if (!entry) return;

  const api = await this.plugin.getAPI(guildId);
  const t = await this.plugin.t(guildId);
  const setting = await this.getSetting(guildId);
  const all = await this.resolveMessageTargets(msg, api.botId);
  const groups = all.length >= chunkThreshold ? chunk(all, mentionChunkSize) : [all];

  for (let index = 0; index < groups.length; index += 1) {
   await this.sendMessageAction(
    msg,
    commandName,
    text,
    groups[index],
    entry,
    t,
    setting,
    index === 0,
   );
  }
 };

 private locked = async (key: string, run: () => Promise<void>): Promise<void> => {
  while (inFlight.has(key)) {
   await wait(lockWaitMs);
  }
  inFlight.add(key);

  try {
   await run();
  } finally {
   inFlight.delete(key);
  }
 };

 private parseSlash = (
  cmd: APIChatInputApplicationCommandInteraction,
 ): {
  authorId: string;
  targetIds: string[];
  text: string;
  otherText: string;
  commandName: string;
 } => {
  const topName = cmd.data.name;
  const isActions = topName.startsWith(ACTIONS_COMMAND_PREFIX);
  const sub = isActions ? getSubcommand(cmd) : null;
  const commandName = (isActions ? (sub?.name ?? topName) : topName).toLowerCase();
  const options: APIApplicationCommandInteractionDataOption[] =
   (isActions ? sub?.options : cmd.data.options) ?? [];

  const authorId = cmd.member?.user.id ?? cmd.user?.id ?? '';

  const targetIds: string[] = [];
  userOptionNames.forEach((name) => {
   const option = options.find((o) => o.name === name);
   if (option?.type === ApplicationCommandOptionType.User) targetIds.push(option.value);
  });

  const textOption = options.find((o) => o.name === 'text');
  const text = textOption?.type === ApplicationCommandOptionType.String ? textOption.value : '';

  const entry = interactions.find((c) => c.name === commandName);
  const otherText = (entry?.specialOptions ?? [])
   .map((special) => {
    const option = options.find((o) => o.name === special.name);
    return option?.type === ApplicationCommandOptionType.String ? option.value : '';
   })
   .filter(Boolean)
   .join(' ');

  return { authorId, targetIds, text, otherText, commandName };
 };

 private resolveComponentExec = async (message: ChainMessage): Promise<string | null> => {
  const metaId = message.interaction_metadata?.user?.id;
  if (metaId) return metaId;

  const state = await getMessageState.call(this.plugin.client, message.id);
  return state?.exec ?? null;
 };

 private resolveMessageTargets = async (
  msg: ExtractPayload<GatewayDispatchEvents.MessageCreate>,
  botId: string,
 ): Promise<string[]> => {
  const mentioned = msg.mentions.map((u) => u.id).filter((id) => id !== botId);
  if (mentioned.length) return mentioned;

  const reference = msg.referenced_message;
  if (!reference) return [];
  if (reference.author.id !== botId) return [reference.author.id];

  const state = await getMessageState.call(this.plugin.client, reference.id);
  return state?.exec ? [state.exec] : [];
 };

 private getSetting = async (guildId: string | undefined): Promise<RPSettingView> => {
  const row = guildId
   ? await this.plugin.client.db.client.rPSetting.findFirst({ where: { guild: guildId } })
   : null;

  return {
   legacy: row?.legacy ?? false,
   editReplies: row?.editReplies ?? true,
   gifSize: row?.gifSize ?? GifSize.Thumbnail,
   template:
    guildId && row
     ? await resolveSavedContent.call(this.plugin.client, guildId, designRefs(row, designColumns))
     : null,
  };
 };

 private filterBlocked = async (
  targetIds: string[],
  authorId: string,
  commandName: string,
 ): Promise<string[]> => {
  if (!targetIds.length) return [];

  const rows = await this.plugin.client.db.client.rPBlock.findMany({
   where: {
    userId: { in: [...targetIds, authorId] },
    OR: [{ commands: { hasSome: rpCommandFamily(commandName) } }, { commands: { isEmpty: true } }],
   },
  });

  return allowedRPTargets(rows, targetIds, authorId, commandName);
 };

 private buildDesc = (
  authorId: string,
  targetIds: string[],
  lan: RPEntryTranslator,
  andWord: string,
  isComponent: boolean,
  legacy: boolean,
 ): string | null => {
  const author = `<@${authorId}>`;
  const targets = formatMentionList(targetIds, andWord);

  if (targetIds.length === 1 && targetIds[0] === authorId) return lan.self({ author });
  if (!targetIds.length && lan.noOne) return lan.noOne({ author });
  if (lan.request && !isComponent && !legacy) return lan.request({ author });
  if (targetIds.length && lan.others) return lan.others({ author, targets });
  if (targetIds.length === 1 && lan.one) return lan.one({ author, targets });
  if (targetIds.length > 1 && lan.many) return lan.many({ author, targets });

  return null;
 };

 private isRequest = (desc: string, lan: RPEntryTranslator, authorId: string): boolean =>
  !!lan.request && desc === lan.request({ author: `<@${authorId}>` });

 private assembleDescBlock = (desc: string, otherText: string, text: string): string => {
  const block = otherText ? `${desc}  ${otherText}` : desc;
  return text ? `${block}\n"${text}"` : block;
 };

 private freshSurface = async (opts: {
  block: string;
  gif: GifResult;
  setting: RPSettingView;
  t: RPTranslator;
  entry: RPCommand;
  lan: RPEntryTranslator;
  packedTargets: string[];
  request: boolean;
  mention: string;
  subject: RPSubject;
 }): Promise<RPSurface> => {
  const design = await this.designFor(opts.setting, opts.subject, opts.gif);

  return renderSurface({
   format: formatForNew(opts.setting.gifSize, design),
   link: toLink(opts.block, opts.gif),
   size: opts.setting.gifSize,
   sourceLabel: opts.t.gifSrc(),
   mention: opts.mention,
   row: opts.setting.legacy
    ? null
    : this.buildReplyRow({
       entry: opts.entry,
       lan: opts.lan,
       packedTargets: opts.packedTargets,
       request: opts.request,
       otherLabel: opts.t.picker.other(),
      }),
   design,
  });
 };

 private countLine = async (
  entry: RPCommand,
  authorId: string,
  targetIds: string[],
  t: RPTranslator,
 ): Promise<string> => {
  if (!entry.users) return '';

  const command = entry.aliasOf ?? entry.name;
  const lines = await this.plugin.counts.record(command, authorId, targetIds);
  const done = translatorEntry(t, command).counted?.();
  if (!done) return '';

  return lines.map((line) => this.plugin.counts.describe(t, line, done, authorId)).join('\n');
 };

 private designFor = async (
  setting: RPSettingView,
  subject: RPSubject,
  gif: GifResult,
 ): Promise<RPDesign | null> => {
  const { template } = setting;
  const raw = template?.components ?? template?.embed;
  if (!template || !raw || !subject.guildId || !subject.author) return null;

  const vars = {
   ...memberVars(subject.author),
   ...(await serverVars.call(this.plugin, subject.guildId)),
   ...(await memberCountVars.call(this.plugin, subject.guildId, raw)),
   action: subject.desc,
   text: subject.text,
   source: gif.animeName ?? '',
   targets: subject.targets,
   count: subject.count,
   gif: gif.url ?? '',
  };
  if (unfilledMediaSlot(raw, vars)) return null;

  return {
   ...(template.embed ? { embed: interpolate(template.embed, vars) } : {}),
   ...(template.components ? { components: interpolate(template.components, vars) } : {}),
   gifPlaced: hasGifPlaceholder(raw),
  };
 };

 private surfacePayload = (surface: RPSurface, origin: string, reason: string): MessagePayload => {
  const payload = new MessagePayload(this.plugin.client, { origin, reason })
   .setFlags(surface.flags)
   .setContent(surface.content)
   .setComponents(surface.components);

  return surface.embeds.length ? payload.setEmbeds(surface.embeds) : payload;
 };

 private buildReplyRow = (opts: {
  entry: RPCommand;
  lan: RPEntryTranslator;
  packedTargets: string[];
  request: boolean;
  otherLabel: string;
 }): RPReplyRow => {
  const { entry, lan, packedTargets, request, otherLabel } = opts;
  const buttons = entry.buttons ?? [];
  const maxPrefix = Math.max(
   RPRoute.More.length,
   ...buttons.map((b) => RPRoute.React.length + 1 + b.length),
  );
  const capped = capPackedTargets(packedTargets, maxPrefix);
  const firstStyle = request ? ButtonStyle.Success : ButtonStyle.Primary;

  const row = new ActionRowBuilder<ButtonBuilder>();
  buttons.forEach((b, index) =>
   row.addComponents(
    new ButtonBuilder()
     .setStyle(index ? ButtonStyle.Secondary : firstStyle)
     .setLabel(lan.buttons?.[b]?.() ?? b)
     .setCustomId(this.plugin.getRoute(RPRoute.React, b, ...capped)),
   ),
  );

  return row
   .addComponents(
    new ButtonBuilder()
     .setStyle(ButtonStyle.Secondary)
     .setLabel(otherLabel)
     .setCustomId(this.plugin.getRoute(RPRoute.More, ...capped)),
   )
   .toJSON();
 };

 private buildPicker = (t: RPTranslator, exec: string | null): APIContainerComponent => {
  const container = new ContainerBuilder().addTextDisplayComponents(
   new TextDisplayBuilder().setContent(`### ${t.picker.title({ user: exec ? `<@${exec}>` : '' })}`),
  );

  Object.values(RPMood).forEach((mood) =>
   container
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${t.picker.moods[mood]()}**`))
    .addActionRowComponents(
     new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
       .setCustomId(this.plugin.getRoute(RPRoute.Pick, mood))
       .setPlaceholder(t.picker.placeholder())
       .addOptions(
        pickableCommands
         .filter((c) => c.mood === mood)
         .map((c) =>
          new StringSelectMenuOptionBuilder()
           .setLabel(c.name)
           .setValue(c.name)
           .setDescription(c.desc),
         ),
       ),
     ),
    ),
  );

  return container.toJSON();
 };

 private composeChain = async (opts: {
  message: ChainMessage;
  commandName: string;
  packedUsers: string[];
  authorId: string;
  t: RPTranslator;
  guildId: string | undefined;
  author: APIUser | undefined;
 }): Promise<RPChain | null> => {
  const { message, commandName, packedUsers, authorId, t, guildId } = opts;
  const setting = await this.getSetting(guildId);
  const execId = await this.resolveComponentExec(message);
  const filtered = await this.filterBlocked(execId ? [execId] : [], authorId, commandName);
  const entry = interactions.find((c) => c.name === commandName);
  const lan = translatorEntry(t, commandName);
  const desc = entry
   ? this.buildDesc(authorId, filtered, lan, t.base.t.and(), true, setting.legacy)
   : null;

  if (!entry || !desc || (entry.reqUser && !filtered.length)) return null;

  const gif = await this.plugin.gifs.get(commandName);
  const responders = packedUsers.filter((p) => p !== packUserId(authorId) && p !== EVERYONE);
  const responderIds = responders.map(unpackUserId);
  const format = formatOfMessage(message);
  const previous: RPPrevious = {
   embeds: message.embeds,
   components: (message.components ?? []) as unknown as APIMessageTopLevelComponent[],
  };
  const state = await getMessageState.call(this.plugin.client, message.id);
  const isAtLimit = previousLinks(format, previous) > atLimitCount;
  const dropOldest = !responders.length && !setting.legacy && this.wasRequest(state, t);
  const mention = formatMentionList(responderIds, t.base.t.and());
  const design = await this.designFor(
   setting,
   {
    guildId,
    author: opts.author,
    desc,
    text: '',
    targets: mention,
    count: await this.countLine(entry, authorId, filtered, t),
   },
   gif,
  );

  const surface = renderSurface({
   format,
   link: toLink(this.assembleDescBlock(desc, '', ''), gif),
   size: setting.gifSize,
   sourceLabel: t.gifSrc(),
   mention,
   row:
    !setting.legacy && responders.length > 0 && !isAtLimit
     ? this.buildReplyRow({
        entry,
        lan,
        packedTargets: responders,
        request: false,
        otherLabel: t.picker.other(),
       })
     : null,
   previous,
   dropOldest,
   design,
   layout: state?.layout ?? null,
  });

  return { surface, responderIds, setting };
 };

 private wasRequest = (state: RPMessageState | null, t: RPTranslator): boolean => {
  const topEntry = state ? interactions.find((c) => c.name === state.cmd) : undefined;
  return !!topEntry && !!translatorEntry(t, topEntry.name).request;
 };

 private chainPayload = (chain: RPChain, origin: string): MessagePayload =>
  this.surfacePayload(chain.surface, origin, 'RP action chain').setAllowedMentionsUsers(
   chain.responderIds,
  );

 private respondComponent = async (
  cmd: APIMessageComponentInteraction,
  commandName: string,
  packedUsers: string[],
  authorId: string,
  t: RPTranslator,
  guildId: string | undefined,
 ): Promise<void> => {
  const chain = await this.composeChain({
   message: cmd.message,
   commandName,
   packedUsers,
   authorId,
   t,
   guildId,
   author: cmd.member?.user ?? cmd.user,
  });

  if (!chain) {
   await this.ephemeralReply(cmd, t.errors.cantRP());
   return;
  }

  const payload = this.chainPayload(chain, 'RPEngine.respondComponent');
  const channelId = cmd.channel?.id ?? cmd.channel_id;

  if (chain.setting.editReplies || !channelId || !guildId) {
   await payload.update(cmd);
   await setMessageState.call(this.plugin.client, cmd.message.id, {
    exec: authorId,
    cmd: commandName,
    initial: false,
    ...withLayout(chain.surface.layout),
   });
   return;
  }

  await (
   await this.plugin.getInteractionAPI(cmd)
  ).channels.deleteMessage(channelId, cmd.message.id, {
   origin: 'RPEngine.respondComponent',
   reason: 'RP action chain replace',
  });
  await payload.reply(cmd);
  await this.storeReplyState(cmd, authorId, commandName, false, chain.surface.layout);
 };

 private respondPick = async (
  cmd: APIMessageComponentInteraction,
  state: RPPickState,
  commandName: string,
  authorId: string,
  t: RPTranslator,
 ): Promise<void> => {
  const hooks = this.plugin.client.getBaseAPI().webhooks;
  const message = await hooks.getMessage(state.app, state.token, original, undefined, pickDebug);

  if (message instanceof RequestHandlerError) {
   await this.notePicker(cmd, t.picker.expired());
   return;
  }

  const chain = await this.composeChain({
   message,
   commandName,
   packedUsers: state.users,
   authorId,
   t,
   guildId: cmd.guild_id,
   author: cmd.member?.user ?? cmd.user,
  });

  if (!chain) {
   await this.notePicker(cmd, t.errors.cantRP());
   return;
  }

  const body = this.chainPayload(chain, 'RPEngine.respondPick').getAPIPayload();
  const posted = chain.setting.editReplies
   ? await hooks.editMessage(state.app, state.token, original, body, pickDebug)
   : await this.repost(cmd, state, body);

  if (!posted || posted instanceof RequestHandlerError) {
   await this.notePicker(cmd, t.picker.expired());
   return;
  }

  await setMessageState.call(this.plugin.client, posted.id, {
   exec: authorId,
   cmd: commandName,
   initial: false,
   ...withLayout(chain.surface.layout),
  });
  await hooks.deleteMessage(cmd.application_id, cmd.token, original, undefined, pickDebug);
 };

 private repost = async (
  cmd: APIMessageComponentInteraction,
  state: RPPickState,
  body: ReturnType<MessagePayload['getAPIPayload']>,
 ) => {
  await this.plugin.client
   .getBaseAPI()
   .webhooks.deleteMessage(state.app, state.token, original, undefined, pickDebug);
  return (await this.plugin.getInteractionAPI(cmd)).interactions.followUp(
   state.token,
   body,
   pickDebug,
  );
 };

 private notePicker = (cmd: APIMessageComponentInteraction, content: string): Promise<unknown> =>
  this.plugin.client
   .getBaseAPI()
   .webhooks.editMessage(
    cmd.application_id,
    cmd.token,
    original,
    { components: [new TextDisplayBuilder().setContent(content).toJSON()] },
    pickDebug,
   );

 private sendMessageAction = async (
  msg: ExtractPayload<GatewayDispatchEvents.MessageCreate>,
  commandName: string,
  text: string,
  group: string[],
  entry: RPCommand,
  t: RPTranslator,
  setting: RPSettingView,
  isFirst: boolean,
 ): Promise<void> => {
  const guildId = msg.guild_id as string;
  const authorId = msg.author.id;
  const api = await this.plugin.getAPI(guildId);
  const filtered = await this.filterBlocked(group, authorId, commandName);
  const lan = translatorEntry(t, commandName);
  const desc = this.buildDesc(authorId, filtered, lan, t.base.t.and(), false, setting.legacy);

  if (!desc || (entry.reqUser && !filtered.length)) {
   await sendTransientError.call(this.plugin, {
    content: group.length ? t.errors.cantRP() : t.errors.noUserMentioned(),
    channelId: msg.channel_id,
    guildId,
    triggerId: msg.id,
    origin: 'RPEngine.sendMessageAction',
    reason: 'RP action error',
   });
   return;
  }

  const gif = await this.plugin.gifs.get(commandName);
  const targets = formatMentionList(filtered, t.base.t.and());
  const fresh = {
   block: this.assembleDescBlock(desc, '', text),
   gif,
   setting,
   t,
   entry,
   lan,
   packedTargets: filtered.length ? filtered.map(packUserId) : [EVERYONE],
   request: this.isRequest(desc, lan, authorId),
   subject: {
    guildId,
    author: msg.author,
    desc,
    text,
    targets,
    count: await this.countLine(entry, authorId, filtered, t),
   },
  };

  if (isFirst) {
   await api.channels
    .deleteMessage(msg.channel_id, msg.id, {
     origin: 'RPEngine.sendMessageAction',
     reason: 'RP action trigger cleanup',
    })
    .catch(() => undefined);
  }

  const plain = await this.freshSurface({ ...fresh, mention: '' });
  const created = await api.channels.createMessage(
   msg.channel_id,
   this.surfacePayload(plain, 'RPEngine.sendMessageAction', 'RP action message')
    .setAllowedMentionsUsers([])
    .getAPIPayload(),
   { origin: 'RPEngine.sendMessageAction', reason: 'RP action message' },
  );
  if (created instanceof RequestHandlerError) return;

  const final = targets ? await this.freshSurface({ ...fresh, mention: targets }) : plain;
  if (targets) {
   await this.surfacePayload(final, 'RPEngine.sendMessageAction', 'RP action mention')
    .setAllowedMentionsUsers(filtered)
    .edit(created.channel_id, created.id, guildId, api);
  }

  await setMessageState.call(this.plugin.client, created.id, {
   exec: authorId,
   cmd: commandName,
   initial: true,
   ...withLayout(final.layout),
  });
 };

 private storeReplyState = async (
  cmd: APIInteraction,
  authorId: string,
  commandName: string,
  initial: boolean,
  layout: RPLayout | null = null,
 ): Promise<void> => {
  const api = await this.plugin.getInteractionAPI(cmd);
  const created = await api.interactions.getOriginalReply(cmd.token, {
   origin: 'RPEngine.storeReplyState',
   reason: 'RP action state',
  });

  if (created && !(created instanceof RequestHandlerError)) {
   await setMessageState.call(this.plugin.client, created.id, {
    exec: authorId,
    cmd: commandName,
    initial,
    ...withLayout(layout),
   });
  }
 };

 private ephemeralReply = (cmd: APIInteraction, content: string): Promise<unknown> =>
  new MessagePayload(this.plugin.client, {
   origin: 'RPEngine.ephemeralReply',
   reason: 'RP action guard',
  })
   .setContent(content)
   .setFlags(MessageFlags.Ephemeral)
   .reply(cmd);
}
