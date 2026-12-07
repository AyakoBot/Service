import { RequestHandlerError } from '@ayako/api';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 SeparatorBuilder,
 StringSelectMenuBuilder,
 StringSelectMenuOptionBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import {
 ButtonStyle,
 ComponentType,
 MessageFlags,
 type APIApplicationCommandInteraction,
 type APIInteraction,
 type APIMessageComponentInteraction,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../../Classes/abstracts/MessagePayload.js';
import type Plugin from '../../../../Classes/abstracts/Plugin.js';
import { Colors } from '../../../../Types/index.js';
import { BuilderSite, builderSiteRow } from '../../../../Util/builderLinks.js';
import { deleteSavedDesign } from '../../../../Util/designUsage.js';
import { RespondMode } from '../../../../Util/respondMode.js';
import threadOpenError from '../../../../Util/threadOpenError.js';
import { buttonEmoji, textEmote } from '../../../settings/Util/settingsEmotes.js';
import { ComponentBuilderCommand, ComponentBuilderSubcommand } from '../../Classes/Commands.js';
import { wipComponentLimit } from '../../Classes/Nodes.js';
import { ComponentBuilderRoute } from '../../Classes/Routes.js';
import CustomComponents from '../../CustomComponents.js';
import type ComponentBuilderPlugin from '../../Plugin.js';
import { authorizeManage, ephemeralNote } from '../../Util/builderContext.js';
import { countComponents, type WipTree } from '../../Util/componentTree.js';
import { openThread } from '../../Util/openThread.js';

const selectLimit = 25;
const externalBuilders = [
 BuilderSite.DiscordBuilders,
 BuilderSite.Discohook,
 BuilderSite.MessageStyle,
];

const buildStartSurface = async function (
 this: ComponentBuilderPlugin,
 cmd: APIInteraction,
 selectedId: string | null,
) {
 const guildId = cmd.guild_id as string;
 const t = await this.t(guildId);
 const api = await this.getInteractionAPI(cmd);
 const emotes = this.client.emojis.for(api);
 const saved = await CustomComponents.all(this.client, guildId);

 const container = new ContainerBuilder().setAccentColor(Colors.Info);

 container.addTextDisplayComponents(
  new TextDisplayBuilder().setContent(
   `# ${textEmote(emotes.json)} ${t.start.title()}\n-# ${t.start.desc()}`,
  ),
 );
 container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

 container.addActionRowComponents(
  new ActionRowBuilder<ButtonBuilder>().addComponents(
   new ButtonBuilder()
    .setStyle(ButtonStyle.Primary)
    .setCustomId(this.getRoute(ComponentBuilderRoute.Start))
    .setLabel(t.start.fresh())
    .setEmoji(buttonEmoji(emotes.plus)),
   new ButtonBuilder()
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(this.getRoute(ComponentBuilderRoute.ImportJson))
    .setLabel(t.base.t.Import())
    .setEmoji(buttonEmoji(emotes.json)),
  ),
 );
 container.addTextDisplayComponents(
  new TextDisplayBuilder().setContent(`-# ${t.base.builderSites.hint()}`),
 );
 container.addActionRowComponents(builderSiteRow(externalBuilders));

 if (saved.length) {
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  container.addActionRowComponents(
   new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
     .setCustomId(this.getRoute(ComponentBuilderRoute.LoadPick))
     .setPlaceholder(t.start.savedPlaceholder())
     .setMinValues(1)
     .setMaxValues(1)
     .addOptions(
      saved.slice(0, selectLimit).map((row) =>
       new StringSelectMenuOptionBuilder()
        .setLabel((row.name || t.settings.unnamed()).slice(0, 100))
        .setValue(String(row.id))
        .setEmoji(buttonEmoji(emotes.save))
        .setDefault(String(row.id) === selectedId),
      ),
     ),
   ),
  );
  container.addActionRowComponents(
   new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
     .setStyle(ButtonStyle.Primary)
     .setCustomId(this.getRoute(ComponentBuilderRoute.LoadOpen, selectedId ?? ''))
     .setLabel(t.start.loadSelected())
     .setEmoji(buttonEmoji(emotes.edit))
     .setDisabled(!selectedId),
    new ButtonBuilder()
     .setStyle(ButtonStyle.Danger)
     .setCustomId(this.getRoute(ComponentBuilderRoute.DeleteSaved, selectedId ?? ''))
     .setLabel(t.start.deleteSelected())
     .setEmoji(buttonEmoji(emotes.trash))
     .setDisabled(!selectedId),
   ),
  );
 }

 return new MessagePayload(this.client, { origin: this.name, reason: 'Component builder start' })
  .setComponents([container.toJSON()])
  .setFlags(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral);
};

const confirmSurface = function (this: ComponentBuilderPlugin, content: string) {
 const container = new ContainerBuilder()
  .setAccentColor(Colors.Success)
  .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));

 return new MessagePayload(this.client, { origin: this.name, reason: 'Component builder confirm' })
  .setComponents([container.toJSON()])
  .setFlags(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral);
};

const respondWith = function (
 this: ComponentBuilderPlugin,
 cmd: APIInteraction,
 content: string,
 respond: RespondMode,
) {
 const payload = confirmSurface.call(this, content);
 if (respond === RespondMode.Reply) payload.reply(cmd);
 else payload.update(cmd);
};

export const openIntoThread = async function (
 this: ComponentBuilderPlugin,
 cmd: APIInteraction,
 tree: WipTree,
 respond: RespondMode,
) {
 if (!cmd.guild_id) return;
 const t = await this.t(cmd.guild_id);
 const api = await this.getInteractionAPI(cmd);
 const emotes = this.client.emojis.for(api);

 const size = countComponents(tree);
 if (size > wipComponentLimit) {
  const note = t.errors.tooLargeToOpen({
   count: String(size),
   limit: String(wipComponentLimit),
   command: `/${ComponentBuilderCommand.ComponentBuilder} ${ComponentBuilderSubcommand.ViewSaved}`,
  });
  respondWith.call(this, cmd, `${textEmote(emotes.warning)} ${note}`, respond);
  return;
 }

 const result = await openThread.call(this, cmd, tree);
 const failNote =
  result instanceof RequestHandlerError
   ? threadOpenError(t.base, result, cmd.channel?.id ?? '', api.botId)
   : t.errors.noThread();
 const content =
  typeof result === 'string'
   ? `${textEmote(emotes.enabled)} ${t.start.threadCreated({ channel: `<#${result}>` })}`
   : `${textEmote(emotes.warning)} ${failNote}`;

 respondWith.call(this, cmd, content, respond);
};

export const startOpen = async function (
 this: ComponentBuilderPlugin,
 cmd: APIApplicationCommandInteraction,
) {
 if (!cmd.guild_id) return;
 const payload = await buildStartSurface.call(this, cmd, null);
 payload.reply(cmd);
};

export const startFresh = async function (
 this: ComponentBuilderPlugin,
 cmd: APIMessageComponentInteraction,
) {
 await openIntoThread.call(this, cmd, [], RespondMode.Update);
};

export const loadPick = async function (
 this: ComponentBuilderPlugin,
 cmd: APIMessageComponentInteraction,
) {
 if (!cmd.guild_id) return;
 if (cmd.data.component_type !== ComponentType.StringSelect) return;

 const payload = await buildStartSurface.call(this, cmd, cmd.data.values[0] ?? null);
 payload.update(cmd);
};

export const loadOpen = async function (
 this: ComponentBuilderPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;
 const t = await this.t(cmd.guild_id);

 const row = await CustomComponents.byId(this.client, args[0]);
 if (!row || row.guild !== cmd.guild_id) {
  ephemeralNote.call(this, cmd, t.errors.notFound());
  return;
 }

 await openIntoThread.call(
  this,
  cmd,
  (row.components ?? []) as unknown as WipTree,
  RespondMode.Update,
 );
};

export const openFromAction = async function (
 this: ComponentBuilderPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;
 if (!(await authorizeManage.call(this, cmd))) return;
 const t = await this.t(cmd.guild_id);

 const row = await CustomComponents.byId(this.client, args[0]);
 if (!row || row.guild !== cmd.guild_id) {
  ephemeralNote.call(this, cmd, t.errors.notFound());
  return;
 }

 await openIntoThread.call(
  this,
  cmd,
  (row.components ?? []) as unknown as WipTree,
  RespondMode.Reply,
 );
};

export const deleteSaved = async function (
 this: ComponentBuilderPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;
 if (!(await authorizeManage.call(this, cmd))) return;
 const t = await this.t(cmd.guild_id);

 const row = await CustomComponents.byId(this.client, args[0]);
 if (!row || row.guild !== cmd.guild_id) {
  ephemeralNote.call(this, cmd, t.errors.notFound());
  return;
 }

 const refusal = await deleteSavedDesign.call(this as Plugin, cmd.guild_id, row, () =>
  new CustomComponents(this.client, row.guild, String(row.id)).remove(),
 );
 if (refusal) {
  ephemeralNote.call(this, cmd, refusal);
  return;
 }

 const payload = await buildStartSurface.call(this, cmd, null);
 payload.update(cmd);
};
