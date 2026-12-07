import { RoleLifetime, TierBasis, type BoosterRole } from '@ayako/database';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 LabelBuilder,
 ModalBuilder,
 RoleSelectMenuBuilder,
 SeparatorBuilder,
 StringSelectMenuBuilder,
 StringSelectMenuOptionBuilder,
 TextDisplayBuilder,
 TextInputBuilder,
} from '@discordjs/builders';
import {
 ButtonStyle,
 ComponentType,
 MessageFlags,
 TextInputStyle,
 type APIApplicationCommandInteraction,
 type APIMessageComponentInteraction,
 type APIModalSubmitInteraction,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../../Classes/abstracts/MessagePayload.js';
import type { EmoteSet } from '../../../../Classes/EmojiRegistry.js';
import ephemeralNote from '../../../../Util/ephemeralNote.js';
import { findModalValue } from '../../../../Util/findModalValue.js';
import { mintId } from '../../../../Util/mintId.js';
import { RespondMode } from '../../../../Util/respondMode.js';
import { selectOptionLimit } from '../../../componentBuilder/Classes/Nodes.js';
import { buttonEmoji, textEmote } from '../../../settings/Util/settingsEmotes.js';
import { BoostersModalField, BoostersRoute } from '../../Classes/Routes.js';
import { maxTierRoles, origin } from '../../constants.js';
import type BoostersPlugin from '../../Plugin.js';
import type { BoostersTranslator } from '../../Plugin.js';
import {
 discordPresetDays,
 parseThreshold,
 thresholdOf,
 ThresholdUnit,
} from '../../Util/boostDays.js';
import { partitionConfigRoles } from '../../Util/configRoles.js';
import { tierLabel } from '../../Util/thresholdText.js';

const editorReason = 'Booster-role tier editor';

const loadRows = async function (this: BoostersPlugin, guildId: string): Promise<BoosterRole[]> {
 return this.client.db.client.boosterRole.findMany({ where: { guild: guildId } });
};

const loadRow = async function (
 this: BoostersPlugin,
 guildId: string,
 rowId: string,
): Promise<BoosterRole | null> {
 return this.client.db.client.boosterRole.findFirst({ where: { id: rowId, guild: guildId } });
};

const byDays = (a: BoosterRole, b: BoosterRole): number => Number(a.days) - Number(b.days);

const rowLabel = (row: BoosterRole, t: BoostersTranslator): string => tierLabel(row, t);

const thresholdInput = (days: number): string => {
 const { unit, amount } = thresholdOf(days);
 return unit === ThresholdUnit.Months ? `${amount}m` : String(amount);
};

const rowRoles = (row: BoosterRole, t: BoostersTranslator): string =>
 (row.roles.length ? row.roles.map((roleId) => `<@&${roleId}>`).join(', ') : t.base.t.None());

const renderList = function (
 this: BoostersPlugin,
 rows: BoosterRole[],
 t: BoostersTranslator,
 emotes: EmoteSet,
) {
 const sorted = [...rows].sort(byDays);
 const lines = sorted.length
  ? sorted
     .map((row) =>
      t.editors.tiers.line({
       tier: rowLabel(row, t),
       lifetime: t.editors.tiers.lifetime[row.lifetime](),
       roles: rowRoles(row, t),
      }),
     )
     .join('\n')
  : t.editors.tiers.empty();

 const container = new ContainerBuilder();
 container.addTextDisplayComponents(
  new TextDisplayBuilder().setContent(
   `# ${textEmote(emotes.boosterRole)} ${t.editors.tiers.title()}\n${lines}`,
  ),
 );
 container.addTextDisplayComponents(
  new TextDisplayBuilder().setContent(`-# ${t.settings.sections.tierNote()}`),
 );
 container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

 if (sorted.length) {
  container.addActionRowComponents(
   new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
     .setCustomId(this.getRoute(BoostersRoute.TierEdit))
     .setPlaceholder(t.editors.tiers.editPlaceholder().slice(0, 100))
     .setMinValues(1)
     .setMaxValues(1)
     .addOptions(
      sorted
       .slice(0, selectOptionLimit)
       .map((row) =>
        new StringSelectMenuOptionBuilder()
         .setLabel(rowLabel(row, t).slice(0, 100))
         .setValue(row.id),
       ),
     ),
   ),
  );
 }

 container.addActionRowComponents(
  new ActionRowBuilder<ButtonBuilder>().addComponents(
   new ButtonBuilder()
    .setStyle(ButtonStyle.Success)
    .setCustomId(this.getRoute(BoostersRoute.TierAdd))
    .setLabel(t.base.t.Add())
    .setEmoji(buttonEmoji(emotes.plus)),
   new ButtonBuilder()
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(this.getRoute(BoostersRoute.TierPreset))
    .setLabel(t.editors.tiers.preset())
    .setEmoji(buttonEmoji(emotes.boost)),
  ),
 );

 return new MessagePayload(this.client, { origin, reason: editorReason }).setComponents([
  container.toJSON(),
 ]);
};

const renderEditor = function (
 this: BoostersPlugin,
 row: BoosterRole,
 t: BoostersTranslator,
 emotes: EmoteSet,
 note: string | null,
) {
 const container = new ContainerBuilder();
 container.addTextDisplayComponents(
  new TextDisplayBuilder().setContent(
   `# ${textEmote(emotes.boosterRole)} ${rowLabel(row, t)}\n-# ${t.editors.tiers.basis[row.basis]()}, ${t.editors.tiers.lifetime[row.lifetime]()}\n${rowRoles(row, t)}`,
  ),
 );

 if (note) {
  container.addTextDisplayComponents(
   new TextDisplayBuilder().setContent(`-# ${textEmote(emotes.warning)} ${note}`),
  );
 }

 container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

 container.addActionRowComponents(
  new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
   new RoleSelectMenuBuilder()
    .setCustomId(this.getRoute(BoostersRoute.TierRoles, row.id))
    .setPlaceholder(t.editors.tiers.rolesPlaceholder().slice(0, 100))
    .setMinValues(0)
    .setMaxValues(maxTierRoles)
    .setDefaultRoles(...row.roles.slice(0, maxTierRoles)),
  ),
 );

 container.addActionRowComponents(
  new ActionRowBuilder<ButtonBuilder>().addComponents(
   new ButtonBuilder()
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(this.getRoute(BoostersRoute.TierBack))
    .setLabel(t.base.t.Back())
    .setEmoji(buttonEmoji(emotes.back)),
   new ButtonBuilder()
    .setStyle(ButtonStyle.Primary)
    .setCustomId(this.getRoute(BoostersRoute.TierDays, row.id))
    .setLabel(t.editors.tiers.threshold())
    .setEmoji(buttonEmoji(emotes.number)),
   new ButtonBuilder()
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(this.getRoute(BoostersRoute.TierBasis, row.id))
    .setLabel(t.editors.tiers.basis[row.basis]())
    .setEmoji(buttonEmoji(emotes.calendar)),
   new ButtonBuilder()
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(this.getRoute(BoostersRoute.TierLifetime, row.id))
    .setLabel(t.editors.tiers.lifetimeButton[row.lifetime]())
    .setEmoji(buttonEmoji(emotes.timer)),
   new ButtonBuilder()
    .setStyle(ButtonStyle.Danger)
    .setCustomId(this.getRoute(BoostersRoute.TierDelete, row.id))
    .setLabel(t.base.t.Delete())
    .setEmoji(buttonEmoji(emotes.trash)),
  ),
 );

 return new MessagePayload(this.client, { origin, reason: editorReason }).setComponents([
  container.toJSON(),
 ]);
};

const editorChrome = async function (this: BoostersPlugin, guildId: string) {
 return {
  t: await this.t(guildId),
  emotes: this.client.emojis.for(await this.getAPI(guildId)),
 };
};

const showEditor = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction | APIModalSubmitInteraction,
 row: BoosterRole,
 note: string | null = null,
) {
 const { t, emotes } = await editorChrome.call(this, row.guild);

 renderEditor
  .call(this, row, t, emotes, note)
  .setAllowedMentionsRoles([])
  .setAllowedMentionsUsers([])
  .setFlags(MessageFlags.IsComponentsV2)
  .update(cmd);
};

const missingRow = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction | APIModalSubmitInteraction,
) {
 ephemeralNote.call(this, cmd, (await this.t(cmd.guild_id)).errors.tierNotFound());
};

export const list = async function (
 this: BoostersPlugin,
 cmd:
  | APIApplicationCommandInteraction
  | APIMessageComponentInteraction
  | APIModalSubmitInteraction,
 _args: string[],
 respond: RespondMode,
) {
 if (!cmd.guild_id) return;

 const { t, emotes } = await editorChrome.call(this, cmd.guild_id);
 const rows = await loadRows.call(this, cmd.guild_id);

 const payload = renderList
  .call(this, rows, t, emotes)
  .setAllowedMentionsRoles([])
  .setAllowedMentionsUsers([]);

 if (respond === RespondMode.Reply) {
  payload.setFlags(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral).reply(cmd);
  return;
 }

 payload.setFlags(MessageFlags.IsComponentsV2).update(cmd);
};

export const show = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;

 const rowId =
  cmd.data.component_type === ComponentType.StringSelect ? cmd.data.values[0] : args[0];
 const row = await loadRow.call(this, cmd.guild_id, rowId);

 if (!row) {
  await missingRow.call(this, cmd);
  return;
 }

 await showEditor.call(this, cmd, row);
};

export const add = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 _args: string[],
) {
 if (!cmd.guild_id) return;

 const row = await this.client.db.client.boosterRole.create({
  data: { id: mintId(), guild: cmd.guild_id, days: 0 },
 });

 await showEditor.call(this, cmd, row);
};

export const del = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;

 await this.client.db.client.boosterRole.deleteMany({
  where: { id: args[0], guild: cmd.guild_id },
 });

 await list.call(this, cmd, args, RespondMode.Update);
};

export const roles = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;
 if (cmd.data.component_type !== ComponentType.RoleSelect) return;

 const existing = await loadRow.call(this, cmd.guild_id, args[0]);
 if (!existing) {
  await missingRow.call(this, cmd);
  return;
 }

 const t = await this.t(cmd.guild_id);
 const partition = await partitionConfigRoles.call(this, cmd.guild_id, [...cmd.data.values], t);

 const row = await this.client.db.client.boosterRole.update({
  where: { id: existing.id },
  data: { roles: partition.ok },
 });

 await showEditor.call(this, cmd, row, partition.reasons);
};

export const days = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;

 const row = await loadRow.call(this, cmd.guild_id, args[0]);
 if (!row) {
  await missingRow.call(this, cmd);
  return;
 }

 const t = await this.t(cmd.guild_id);
 const built = new ModalBuilder()
  .setCustomId(this.getRoute(BoostersRoute.TierDaysSave, row.id))
  .setTitle(t.editors.tiers.thresholdTitle().slice(0, 45))
  .addLabelComponents(
   new LabelBuilder()
    .setLabel(t.editors.tiers.threshold().slice(0, 45))
    .setTextInputComponent(
     new TextInputBuilder()
      .setCustomId(BoostersModalField.Days)
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setPlaceholder(t.editors.tiers.thresholdPlaceholder().slice(0, 100))
      .setValue(thresholdInput(Number(row.days))),
    ),
  );

 const api = await this.getAPI(cmd.guild_id);
 api.interactions.createModal(cmd.id, cmd.token, built.toJSON(), {
  origin,
  reason: 'Opening the booster-role tier threshold modal',
 });
};

export const daysSave = async function (
 this: BoostersPlugin,
 cmd: APIModalSubmitInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;

 const existing = await loadRow.call(this, cmd.guild_id, args[0]);
 if (!existing) {
  await missingRow.call(this, cmd);
  return;
 }

 const t = await this.t(cmd.guild_id);
 const raw = (findModalValue(cmd.data.components, BoostersModalField.Days) ?? '').trim();
 const parsed = parseThreshold(raw);

 if (parsed === null) {
  await showEditor.call(this, cmd, existing, t.errors.invalidThreshold());
  return;
 }

 const row = await this.client.db.client.boosterRole.update({
  where: { id: existing.id },
  data: { days: parsed },
 });

 await showEditor.call(this, cmd, row);
};

const flip = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 rowId: string,
 data: (row: BoosterRole) => Partial<Pick<BoosterRole, 'basis' | 'lifetime'>>,
) {
 if (!cmd.guild_id) return;

 const existing = await loadRow.call(this, cmd.guild_id, rowId);
 if (!existing) {
  await missingRow.call(this, cmd);
  return;
 }

 const row = await this.client.db.client.boosterRole.update({
  where: { id: existing.id },
  data: data(existing),
 });

 await showEditor.call(this, cmd, row);
};

export const basis = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 await flip.call(this, cmd, args[0], (row) => ({
  basis: row.basis === TierBasis.run ? TierBasis.total : TierBasis.run,
 }));
};

export const lifetime = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 await flip.call(this, cmd, args[0], (row) => ({
  lifetime: row.lifetime === RoleLifetime.boosting ? RoleLifetime.forever : RoleLifetime.boosting,
 }));
};

export const preset = async function (
 this: BoostersPlugin,
 cmd: APIMessageComponentInteraction,
 args: string[],
) {
 if (!cmd.guild_id) return;

 const rows = await loadRows.call(this, cmd.guild_id);
 const missing = discordPresetDays.filter(
  (days) => !rows.some((row) => row.basis === TierBasis.run && Number(row.days) === days),
 );

 await this.client.db.client.boosterRole.createMany({
  data: missing.map((days) => ({ id: mintId(), guild: cmd.guild_id ?? '', days, basis: TierBasis.run })),
 });

 await list.call(this, cmd, args, RespondMode.Update);
};
