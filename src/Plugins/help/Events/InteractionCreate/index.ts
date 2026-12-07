import { ActionRowBuilder, ContainerBuilder, TextInputBuilder } from '@discordjs/builders';
import {
 InteractionType,
 PermissionFlagsBits,
 TextInputStyle,
 type APIApplicationCommandAutocompleteInteraction,
 type APIChatInputApplicationCommandInteraction,
 type APIInteraction,
 type APIMessageComponentInteraction,
 type APIModalSubmitInteraction,
} from 'discord-api-types/v10';

import { SettingsCategory } from '../../../../Classes/abstracts/Plugin.js';
import { findModalValue } from '../../../../Util/findModalValue.js';
import { RespondMode } from '../../../../Util/respondMode.js';
import { HelpCommand } from '../../Classes/Commands.js';
import { HelpView, blankSession, type SessionEntry } from '../../Classes/HelpSession.js';
import { HelpField, HelpRoute, LegacyRoute, queryLimit, routeSpace } from '../../Classes/Routes.js';
import { topicOfSettings } from '../../Classes/Topics.js';
import { groupSlot } from '../../Util/blocks.js';
import { groupKey, groupsOf } from '../../Util/catalog.js';
import { contextFor } from '../../Util/context.js';
import { pageFor, resolvedPage } from '../../Util/pageFor.js';
import { pathOf } from '../../Util/path.js';
import { deferredPanel, respondNotice, staticCopy, type ViewContext } from '../../Util/render.js';
import { panelOf } from '../../Views/index.js';
import help, { autocomplete } from './command.js';
import plugins from './plugins.js';
import type HelpPlugin from '../../Plugin.js';

type Change = Partial<SessionEntry>;
type Step = (ctx: ViewContext, value: string) => Change;
type Handler = (this: HelpPlugin, cmd: APIMessageComponentInteraction, args: string[]) => unknown;
type ComponentRoute = Exclude<HelpRoute, HelpRoute.Find>;

const hasManageGuild = (permissions?: string): boolean =>
 Boolean(
  permissions &&
  (BigInt(permissions) & PermissionFlagsBits.ManageGuild) === PermissionFlagsBits.ManageGuild,
 );

const parseRoute = (customId: string): { route: string; args: string[] } => {
 const [route, ...args] = customId.split('_');

 return { route: route ?? '', args };
};

const valueOf = (cmd: APIMessageComponentInteraction, args: string[]): string =>
 ('values' in cmd.data ? cmd.data.values[0] : args[1]) ?? '';

const sessionNotice = async function (this: HelpPlugin, cmd: APIInteraction): Promise<void> {
 const t = await this.t(cmd.guild_id ?? null);

 await respondNotice.call(this, cmd, t.panel.expired({ help: '`/help`' }));
};

const update = async function (
 this: HelpPlugin,
 cmd: APIInteraction,
 sessionId: string,
 change: (ctx: ViewContext) => Change,
): Promise<void> {
 const session = this.sessions.get(sessionId);
 if (!session) {
  await sessionNotice.call(this, cmd);
  return;
 }

 await deferredPanel.call(this, cmd, true, RespondMode.Update, async () => {
  const ctx = await contextFor.call(this, cmd, sessionId, session);
  const next: SessionEntry = { ...session, notice: null, ...change(ctx) };
  this.sessions.update(sessionId, next);

  return [panelOf({ ...ctx, session: next })];
 });
};

const navigate = (step: Step): Handler =>
 function (cmd, args) {
  return update.call(this, cmd, args[0] ?? '', (ctx) => step(ctx, valueOf(cmd, args)));
 };

const hasTopic = (ctx: ViewContext): boolean =>
 !ctx.catalog.flat && ctx.catalog.topics.some((group) => group.topic === ctx.session.topic);

const upToTopic = (ctx: ViewContext): Change =>
 hasTopic(ctx) ? { view: HelpView.Topic } : blankSession;

const backFromGroup = (ctx: ViewContext): Change => {
 const slot = groupSlot(ctx);

 return slot && slot.groups.length > 1
  ? { view: HelpView.Command, path: slot.top.name }
  : upToTopic(ctx);
};

const backSteps: Record<HelpView, (ctx: ViewContext) => Change> = {
 [HelpView.Home]: () => blankSession,
 [HelpView.Topic]: () => blankSession,
 [HelpView.Settings]: () => blankSession,
 [HelpView.Area]: () => ({ view: HelpView.Settings }),
 [HelpView.Command]: upToTopic,
 [HelpView.Rp]: upToTopic,
 [HelpView.Group]: backFromGroup,
 [HelpView.Leaf]: (ctx) => (ctx.session.group ? { view: HelpView.Group } : upToTopic(ctx)),
};

const listedEntries = (ctx: ViewContext) =>
 ctx.session.topic
  ? (ctx.catalog.topics.find((group) => group.topic === ctx.session.topic)?.entries ?? [])
  : ctx.catalog.entries;

const openTopic: Step = (ctx, value) => {
 const group = ctx.catalog.topics.find((candidate) => candidate.topic === value);

 return group ? { view: HelpView.Topic, topic: group.topic, topicPage: 1 } : {};
};

const openEntry: Step = (ctx, value) => {
 const entry = listedEntries(ctx)[Number(value)];

 if (!entry) return { view: ctx.session.topic ? HelpView.Topic : HelpView.Home };

 return pageFor(ctx.catalog, ctx.data.surface, entry.views[0]!);
};

const openGroup: Step = (ctx, value) => {
 const name = ctx.session.path ? pathOf(ctx.session.path)[0] : undefined;
 const top = name ? ctx.data.surface.byPath.get(name) : undefined;
 const group = top ? groupsOf(ctx.data.surface, top)[Number(value)] : undefined;

 return top && group ? { view: HelpView.Group, group: groupKey(top, group), page: 1 } : {};
};

const openLeaf: Step = (ctx, value) => {
 const slot = groupSlot(ctx);
 const leaf = slot?.groups[slot.index]!.leaves[Number(value)];

 return leaf ? { view: HelpView.Leaf, path: leaf.fullName } : {};
};

const openPage: Step = (ctx, value) => {
 const page = Number(value);

 if (!Number.isInteger(page)) return {};

 return ctx.session.view === HelpView.Topic ? { topicPage: page } : { page };
};

const topicArea = (ctx: ViewContext): string | undefined =>
 Object.values(SettingsCategory).find(
  (category) =>
   topicOfSettings(category) === ctx.session.topic &&
   ctx.data.settings.some((entry) => entry.category === category),
 );

const openSettings: Step = (ctx) => {
 const area = ctx.session.view === HelpView.Topic ? topicArea(ctx) : undefined;

 return area ? { view: HelpView.Area, area, page: 1 } : { view: HelpView.Settings };
};

const openCommands: Step = (ctx) => {
 const topic = ctx.session.area ? topicOfSettings(ctx.session.area) : null;

 return topic ? { view: HelpView.Topic, topic, topicPage: 1 } : {};
};

const search: Handler = async function (cmd, args) {
 const sessionId = args[0] ?? '';
 if (!this.sessions.get(sessionId)) {
  await sessionNotice.call(this, cmd);
  return;
 }

 const t = await this.t(cmd.guild_id ?? null);

 await this.client.getBaseAPI().interactions.createModal(
  cmd.id,
  cmd.token,
  {
   custom_id: this.getRoute(HelpRoute.Find, sessionId),
   title: t.base.t.Search(),
   components: [
    new ActionRowBuilder<TextInputBuilder>()
     .addComponents(
      new TextInputBuilder()
       .setCustomId(HelpField.Query)
       .setLabel(t.panel.searchLabel())
       .setStyle(TextInputStyle.Short)
       .setMaxLength(queryLimit)
       .setRequired(true),
     )
     .toJSON(),
   ],
  },
  { origin: this.name, reason: 'Help search' },
 );
};

const share: Handler = async function (cmd, args) {
 if (!hasManageGuild(cmd.member?.permissions)) {
  const t = await this.t(cmd.guild_id ?? null);
  await respondNotice.call(this, cmd, t.navigator.unavailable());
  return;
 }

 const sessionId = args[0] ?? '';
 const session = this.sessions.get(sessionId);
 if (!session) {
  await sessionNotice.call(this, cmd);
  return;
 }

 await deferredPanel.call(this, cmd, false, RespondMode.Reply, async () => [
  new ContainerBuilder(
   staticCopy(
    panelOf(await contextFor.call(this, cmd, sessionId, { ...session, notice: null })).toJSON(),
   ),
  ),
 ]);
};

const legacyRoutes: string[] = Object.values(LegacyRoute);

const isStaleRoute = (route: string): boolean =>
 route.startsWith(routeSpace) && !legacyRoutes.includes(route);

const componentHandlers: Record<ComponentRoute, Handler> = {
 [HelpRoute.Topic]: navigate(openTopic),
 [HelpRoute.Open]: navigate(openEntry),
 [HelpRoute.Group]: navigate(openGroup),
 [HelpRoute.Leaf]: navigate(openLeaf),
 [HelpRoute.Area]: navigate((_, value) => ({ view: HelpView.Area, area: value, page: 1 })),
 [HelpRoute.Home]: navigate(() => blankSession),
 [HelpRoute.Back]: navigate((ctx) => backSteps[ctx.session.view](ctx)),
 [HelpRoute.Page]: navigate(openPage),
 [HelpRoute.Settings]: navigate(openSettings),
 [HelpRoute.Commands]: navigate(openCommands),
 [HelpRoute.Search]: search,
 [HelpRoute.Share]: share,
};

const dispatchComponent = async function (
 this: HelpPlugin,
 cmd: APIMessageComponentInteraction,
): Promise<void> {
 const { route, args } = parseRoute(cmd.data.custom_id);

 if (Object.hasOwn(componentHandlers, route)) {
  await componentHandlers[route as ComponentRoute].call(this, cmd, args);
  return;
 }

 if (isStaleRoute(route)) await sessionNotice.call(this, cmd);
};

const dispatchModal = async function (
 this: HelpPlugin,
 cmd: APIModalSubmitInteraction,
): Promise<void> {
 const { route, args } = parseRoute(cmd.data.custom_id);

 if (route !== HelpRoute.Find) return;

 await update.call(this, cmd, args[0] ?? '', (ctx) =>
  resolvedPage(ctx, findModalValue(cmd.data.components, HelpField.Query) ?? ''),
 );
};

const dispatchCommand = async function (
 this: HelpPlugin,
 cmd: APIChatInputApplicationCommandInteraction,
): Promise<void> {
 switch (cmd.data.name) {
  case HelpCommand.Help:
   await help.call(this, cmd);
   break;
  case HelpCommand.Plugins:
   await plugins.call(this, cmd);
   break;
  default:
   break;
 }
};

export default async function (this: HelpPlugin, cmd: APIInteraction): Promise<void> {
 switch (cmd.type) {
  case InteractionType.ApplicationCommand:
   await dispatchCommand.call(this, cmd as APIChatInputApplicationCommandInteraction);
   break;
  case InteractionType.ApplicationCommandAutocomplete:
   await autocomplete.call(this, cmd as APIApplicationCommandAutocompleteInteraction);
   break;
  case InteractionType.MessageComponent:
   await dispatchComponent.call(this, cmd as APIMessageComponentInteraction);
   break;
  case InteractionType.ModalSubmit:
   await dispatchModal.call(this, cmd as APIModalSubmitInteraction);
   break;
  default:
   break;
 }
}
