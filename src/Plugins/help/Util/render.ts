import { RequestHandlerError } from '@ayako/api';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 SectionBuilder,
 SeparatorBuilder,
 StringSelectMenuBuilder,
 StringSelectMenuOptionBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import type { APIPartialEmoji } from '@discordjs/core';
import {
 ButtonStyle,
 ComponentType,
 MessageFlags,
 SeparatorSpacingSize,
 type APIComponentInContainer,
 type APIContainerComponent,
 type APIInteraction,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import type { EmoteSet } from '../../../Classes/EmojiRegistry.js';
import { Colors } from '../../../Types/index.js';
import type { CommandMention } from '../../../Util/commandMention.js';
import { chunkByLength, containerCharBudget } from '../../../Util/fmt.js';
import { RespondMode } from '../../../Util/respondMode.js';
import { buttonEmoji, textEmote } from '../../settings/Util/settingsEmotes.js';
import type { HelpCommandView, HelpOptionView, HelpPanelData } from '../Classes/HelpTypes.js';
import type { SessionEntry } from '../Classes/HelpSession.js';
import { HelpRoute } from '../Classes/Routes.js';
import { topicOfCommand } from '../Classes/Topics.js';
import type HelpPlugin from '../Plugin.js';
import type { Catalog } from './catalog.js';

export type Translator = Awaited<ReturnType<HelpPlugin['t']>>;

export interface ViewContext {
 data: HelpPanelData;
 catalog: Catalog;
 emotes: EmoteSet;
 mention: CommandMention;
 plugin: HelpPlugin;
 session: SessionEntry;
 sessionId: string;
 t: Translator;
}

export interface NavOptions {
 back?: boolean;
 home?: boolean;
 share?: boolean;
 paging?: { current: number; pages: number };
 extra?: ButtonBuilder[];
}

export interface PanelView {
 container: ContainerBuilder;
 pages: number;
}

const selectLimit = 25;
const labelLimit = 25;
const descriptionLimit = 50;
const navLimit = 5;
const previewSize = 3;
const choiceCap = 10;
const crumbSeparator = ' › ';
const trim = (text: string, limit: number): string =>
 text.length > limit ? `${text.slice(0, limit - 1)}…` : text;

export const accentColor = (): number => Colors.Info;

export const helpEmote = (emote: APIPartialEmoji): string =>
 emote.id ? `${textEmote(emote)} ` : '';

export const codeCommand = (name: string): string => `\`/${name}\``;

export const fit = (content: string): string =>
 content.length > containerCharBudget ? `${content.slice(0, containerCharBudget - 1)}…` : content;

export const paging = (
 lines: string[],
 page: number,
): { chunks: string[]; current: number; pages: number } => {
 const chunks = chunkByLength(lines);
 const pages = chunks.length;
 const current = Math.min(Math.max(page, 1), pages);

 return { chunks, current, pages };
};

export const selectRow = (
 customId: string,
 placeholder: string,
 entries: { label: string; description?: string; value: string; isDefault?: boolean }[],
): ActionRowBuilder<StringSelectMenuBuilder> =>
 new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
  new StringSelectMenuBuilder()
   .setCustomId(customId)
   .setPlaceholder(placeholder)
   .addOptions(
    ...entries.slice(0, selectLimit).map((entry) => {
     const option = new StringSelectMenuOptionBuilder()
      .setLabel(trim(entry.label, labelLimit))
      .setValue(entry.value)
      .setDefault(Boolean(entry.isDefault));

     if (entry.description) option.setDescription(trim(entry.description, descriptionLimit));

     return option;
    }),
   ),
 );

const pagingButtons = (ctx: ViewContext, current: number, pages: number): ButtonBuilder[] =>
 pages <= 1
  ? []
  : [
     new ButtonBuilder()
      .setStyle(ButtonStyle.Secondary)
      .setCustomId(ctx.plugin.getRoute(HelpRoute.Page, ctx.sessionId, current - 1))
      .setEmoji(buttonEmoji(ctx.emotes.prev))
      .setDisabled(current === 1),
     new ButtonBuilder()
      .setStyle(ButtonStyle.Secondary)
      .setCustomId(ctx.plugin.getRoute(HelpRoute.Page, ctx.sessionId, current))
      .setLabel(`${ctx.t.base.t.Page()} ${current}/${pages}`)
      .setDisabled(true),
     new ButtonBuilder()
      .setStyle(ButtonStyle.Secondary)
      .setCustomId(ctx.plugin.getRoute(HelpRoute.Page, ctx.sessionId, current + 1))
      .setEmoji(buttonEmoji(ctx.emotes.next))
      .setDisabled(current === pages),
    ];

export const pageRow = (
 ctx: ViewContext,
 current: number,
 pages: number,
): ActionRowBuilder<ButtonBuilder> | null =>
 pages <= 1
  ? null
  : new ActionRowBuilder<ButtonBuilder>().addComponents(...pagingButtons(ctx, current, pages));

export const routeButton = (
 ctx: ViewContext,
 route: HelpRoute,
 label: string,
 ...args: number[]
): ButtonBuilder =>
 new ButtonBuilder()
  .setStyle(ButtonStyle.Secondary)
  .setCustomId(ctx.plugin.getRoute(route, ctx.sessionId, ...args))
  .setLabel(label);

export const navRow = (
 ctx: ViewContext,
 { back, home, share, paging: pager, extra = [] }: NavOptions,
): ActionRowBuilder<ButtonBuilder> | null => {
 const buttons = [
  ...(back ? [routeButton(ctx, HelpRoute.Back, ctx.t.base.t.Back())] : []),
  ...(home ? [routeButton(ctx, HelpRoute.Home, ctx.t.base.t.Home())] : []),
  ...(pager ? pagingButtons(ctx, pager.current, pager.pages) : []),
  ...(share ? [routeButton(ctx, HelpRoute.Share, ctx.t.base.t.Share())] : []),
  ...extra,
 ].slice(0, navLimit);

 return buttons.length ? new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons) : null;
};

export const breadcrumb = (ctx: ViewContext, parts: string[]): string =>
 `-# ${[ctx.t.panel.crumb(), ...parts].join(crumbSeparator)}`;

export const commandCrumbs = (ctx: ViewContext, top: HelpCommandView, ...rest: string[]): string =>
 breadcrumb(ctx, [ctx.t.topics[topicOfCommand(top.name)](), `/${top.name}`, ...rest]);

export const separator = (): SeparatorBuilder =>
 new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

export const preview = (names: string[], size: number = previewSize): string => {
 const shown = names.slice(0, size).join(', ');
 const rest = names.length - size;

 return rest > 0 ? `${shown} +${rest}` : shown;
};

export const emptyPanel = (ctx: ViewContext): PanelView => {
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(new TextDisplayBuilder().setContent(ctx.t.panel.empty()));
 const nav = navRow(ctx, { home: true });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages: 1 };
};

export const card = (title: string, body: string, button: ButtonBuilder): SectionBuilder =>
 new SectionBuilder()
  .addTextDisplayComponents(new TextDisplayBuilder().setContent(body ? `${title}\n${body}` : title))
  .setButtonAccessory(button);

export const detailsButton = (ctx: ViewContext, index: number): ButtonBuilder =>
 routeButton(ctx, HelpRoute.Open, ctx.t.base.t.Details(), index);

export const usageToken = (option: HelpOptionView): string =>
 option.required ? option.name : `[${option.name}]`;

export const usageLine = (view: HelpCommandView): string =>
 codeCommand(
  [
   view.fullName,
   ...[...view.options].sort((a, b) => Number(b.required) - Number(a.required)).map(usageToken),
  ].join(' '),
 );

const optionHead = (t: Translator, option: HelpOptionView): string =>
 `\`${option.name}\` · ${t.base.t[option.kind]()} · ${
  option.required ? t.options.required() : t.options.optional()
 }`;

export const optionLines = (t: Translator, view: HelpCommandView): string[] =>
 view.options.flatMap((option) => [
  optionHead(t, option),
  ...(option.description ? [`-# ${option.description}`] : []),
  ...(option.choices
   ? [`-# ${t.options.choices({ choices: preview(option.choices, choiceCap) })}`]
   : []),
 ]);

const staticComponents = (component: APIComponentInContainer): APIComponentInContainer[] => {
 if (component.type === ComponentType.ActionRow) return [];
 if (component.type === ComponentType.Section) return component.components;

 return [component];
};

export const staticCopy = (container: APIContainerComponent): APIContainerComponent => ({
 ...container,
 components: container.components.flatMap(staticComponents),
});

const original = '@original';

const panelMeta = (plugin: HelpPlugin) => ({ origin: plugin.name, reason: 'Help panel' });

const deferrals: Record<
 RespondMode,
 (this: HelpPlugin, cmd: APIInteraction, hide: boolean) => Promise<unknown>
> = {
 [RespondMode.Reply]: function (cmd, hide) {
  return this.client
   .getBaseAPI()
   .interactions.defer(
    cmd.id,
    cmd.token,
    { flags: hide ? MessageFlags.Ephemeral : undefined },
    panelMeta(this),
   );
 },
 [RespondMode.Update]: function (cmd) {
  return this.client
   .getBaseAPI()
   .interactions.deferMessageUpdate(cmd.id, cmd.token, undefined, panelMeta(this));
 },
};

const errorPanel = async function (
 this: HelpPlugin,
 cmd: APIInteraction,
 error: Parameters<HelpPlugin['nonFatalError']>[0],
) {
 this.nonFatalError(error, 'Help panel');
 const t = await this.t(cmd.guild_id ?? null);

 return [
  new ContainerBuilder().addTextDisplayComponents(
   new TextDisplayBuilder().setContent(t.base.errors.unknownError()),
  ),
 ];
};

const editPanel = function (this: HelpPlugin, cmd: APIInteraction, containers: ContainerBuilder[]) {
 return this.client.getBaseAPI().webhooks.editMessage(
  cmd.application_id,
  cmd.token,
  original,
  {
   allowed_mentions: { parse: [] },
   with_components: true,
   components: containers.map((container) => container.toJSON()),
   flags: MessageFlags.IsComponentsV2,
  },
  panelMeta(this),
 );
};

export const deferredPanel = async function (
 this: HelpPlugin,
 cmd: APIInteraction,
 hide: boolean,
 via: RespondMode,
 build: () => Promise<ContainerBuilder[]>,
): Promise<void> {
 await deferrals[via].call(this, cmd, hide);

 const containers = await build().catch((error: Error) => errorPanel.call(this, cmd, error));
 const edited = await editPanel.call(this, cmd, containers);

 if (!(edited instanceof RequestHandlerError)) return;

 await editPanel.call(this, cmd, await errorPanel.call(this, cmd, edited));
};

export const respondNotice = function (this: HelpPlugin, cmd: APIInteraction, content: string) {
 return new MessagePayload(this.client, { origin: this.name, reason: 'Help notice' })
  .setContent(content)
  .setFlags(MessageFlags.Ephemeral)
  .reply(cmd);
};
