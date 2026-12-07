import { listRPBlocks, RPBlockScope } from '@ayako/utility';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 StringSelectMenuBuilder,
 StringSelectMenuOptionBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import {
 ButtonStyle,
 InteractionType,
 MessageFlags,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
 type APIMessageComponentSelectMenuInteraction,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import { buttonEmoji } from '../../settings/Util/settingsEmotes.js';
import { interactions, pickableCommands } from '../Constants/interactions.js';
import type RPPlugin from '../Plugin.js';

import DBBlock, { GLOBAL_TARGET } from './DBBlock.js';
import { RPRoute } from './Routes.js';

type Translator = Awaited<ReturnType<RPPlugin['t']>>;

const selectCap = 25;

export default class Block extends DBBlock {
 static async blocked(plugin: RPPlugin, cmd: APIChatInputApplicationCommandInteraction) {
  const userId = cmd.member?.user.id ?? cmd.user?.id ?? '';
  const t = await plugin.t(cmd.guild_id ?? null);
  const rows = await listRPBlocks.call(plugin.client.db.client, userId);
  const total = pickableCommands.length;

  const lines = rows.map((r) =>
   r.blockedUserId === GLOBAL_TARGET
    ? `${t.blocks.globalRow()}\n${t.blocks.count({ count: r.commands.length, total })}`
    : `<@${r.blockedUserId}>\n${t.blocks.count({ count: r.commands.length || total, total })}`,
  );

  const container = new ContainerBuilder()
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`### ${t.blocks.allBlockedUsers()}`),
   )
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(lines.length ? lines.join('\n\n') : t.base.t.None()),
   );

  await new MessagePayload(plugin.client, { origin: plugin.name, reason: 'RP blocked list' })
   .setFlags(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral)
   .setComponents([container.toJSON()])
   .reply(cmd);
 }

 async block(cmd: APIChatInputApplicationCommandInteraction) {
  const row = await super.block(cmd);

  const t = await this.plugin.t(cmd.guild_id ?? null);
  await (await this.view(row.commands, t, cmd)).reply(cmd);
  return row;
 }

 async toggleCommands(cmd: APIMessageComponentSelectMenuInteraction) {
  const stored = (await this.ensure()).commands;

  const { values } = cmd.data;
  const next = [
   ...values.filter((v) => !stored.includes(v)),
   ...stored.filter((v) => !values.includes(v)),
  ];

  const row = await super.toggleCommands(
   cmd,
   next.length || this.targetId === GLOBAL_TARGET ? next : RPBlockScope.All,
  );

  const t = await this.plugin.t(cmd.guild_id ?? null);
  await (await this.view(row?.commands ?? [], t, cmd)).update(cmd);
  return row;
 }

 async unblock(cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction) {
  const t = await this.plugin.t(cmd.guild_id ?? null);

  const removed = await super.unblock(cmd).catch((error: Error) => {
   this.plugin.nonFatalError(error, 'RP unblock delete');
   return false;
  });
  const content = removed
   ? t.blocks.unblocked({ user: `<@${this.targetId}>` })
   : t.blocks.notBlocked();

  const payload = new MessagePayload(this.client, {
   origin: this.plugin.name,
   reason: 'RP unblock',
  })
   .setFlags(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral)
   .setComponents([new TextDisplayBuilder().setContent(content).toJSON()]);

  if (cmd.type === InteractionType.MessageComponent) await payload.update(cmd);
  else await payload.reply(cmd);
  return removed;
 }

 private async view(
  stored: string[],
  t: Translator,
  cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction,
 ): Promise<MessagePayload> {
  const emotes = this.client.emojis.for(await this.plugin.getInteractionAPI(cmd));
  const isGlobal = this.targetId === GLOBAL_TARGET;
  const blockable = pickableCommands;
  const allNames = blockable.map((c) => c.name);
  const blockedList = stored.length || isGlobal ? stored : allNames;
  const availableList = stored.length
   ? allNames.filter((n) => !stored.includes(n))
   : isGlobal
     ? allNames
     : [];

  const asCodes = (names: string[]) => names.map((n) => `\`${n}\``).join(', ') || t.base.t.None();

  const container = new ContainerBuilder()
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
     isGlobal ? t.blocks.globalBlocked() : t.blocks.blocked({ user: `<@${this.targetId}>` }),
    ),
   )
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`${t.blocks.blockedCmds()} ${asCodes(blockedList)}`),
   )
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`${t.blocks.availableCmds()} ${asCodes(availableList)}`),
   );

  const chunkCount = Math.ceil(blockable.length / selectCap);
  for (let i = 0; i < chunkCount; i += 1) {
   const group = blockable.slice(i * selectCap, i * selectCap + selectCap);
   container.addActionRowComponents(
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
     new StringSelectMenuBuilder()
      .setCustomId(this.plugin.getRoute(RPRoute.Block, String(i), this.targetId))
      .setPlaceholder(t.blocks.placeholder())
      .setMinValues(1)
      .setMaxValues(group.length)
      .addOptions(
       group.map((c) => {
        const aliases = interactions
         .filter((alias) => alias.aliasOf === c.name)
         .map((alias) => alias.name)
         .join(', ');
        const option = new StringSelectMenuOptionBuilder()
         .setLabel(c.name)
         .setValue(c.name)
         .setEmoji(buttonEmoji(stored.includes(c.name) ? emotes.cross : emotes.plus));
        if (aliases) option.setDescription(aliases);
        return option;
       }),
      ),
    ),
   );
  }

  if (!isGlobal) {
   container.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
     new ButtonBuilder()
      .setStyle(ButtonStyle.Danger)
      .setLabel(t.blocks.unblockButton())
      .setCustomId(this.plugin.getRoute(RPRoute.Unblock, this.targetId)),
    ),
   );
  }

  return new MessagePayload(this.client, { origin: this.plugin.name, reason: 'RP block view' })
   .setFlags(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral)
   .setComponents([container.toJSON()]);
 }
}
