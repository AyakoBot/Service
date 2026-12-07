import { RequestHandlerError } from '@ayako/api';
import type { VerificationSetting } from '@ayako/database';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 MediaGalleryBuilder,
 MediaGalleryItemBuilder,
 TextDisplayBuilder,
 TextInputBuilder,
} from '@discordjs/builders';
import {
 ApplicationCommandOptionType,
 ButtonStyle,
 MessageFlags,
 TextInputStyle,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
 type APIMessageTopLevelComponent,
 type APIModalSubmitInteraction,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import { Colors } from '../../../Types/index.js';
import ephemeralNote from '../../../Util/ephemeralNote.js';
import { findModalValue } from '../../../Util/findModalValue.js';
import interpolate from '../../../Util/interpolate.js';
import { memberCountVars } from '../../../Util/memberCounts.js';
import { serverVars } from '../../../Util/placeholderVars.js';
import { designRefs, resolveSavedContent } from '../../../Util/savedRef.js';
import type VerificationPlugin from '../Plugin.js';
import { panelDesignColumns } from '../Plugin.js';
import hasVerifyButton from '../Util/hasVerifyButton.js';

import { origin, VerificationOption, VerificationRoute } from './Routes.js';

type Translator = Awaited<ReturnType<VerificationPlugin['t']>>;

const captchaTtlSeconds = 300;
const captchaLength = 4;
const codeInputId = 'code';
const captchaFileName = 'captcha.png';

const captchaKey = (guildId: string, userId: string, captchaId: string) =>
 `verification:captcha:${guildId}:${userId}:${captchaId}`;

export enum PanelOutcome {
 Posted = 'posted',
 NoChannel = 'noChannel',
 Failed = 'failed',
}

const panelNotes: Record<PanelOutcome, (t: Translator) => string> = {
 [PanelOutcome.Posted]: (t) => t.panelPosted(),
 [PanelOutcome.NoChannel]: (t) => t.errors.noChannel(),
 [PanelOutcome.Failed]: (t) => t.errors.panelFailed(),
};

export default class Verification {
 plugin: VerificationPlugin;
 settings: VerificationSetting;

 constructor(plugin: VerificationPlugin, settings: VerificationSetting) {
  this.plugin = plugin;
  this.settings = settings;
 }

 get client() {
  return this.plugin.client;
 }

 get guildId() {
  return this.settings.guild;
 }

 private api() {
  return this.plugin.getAPI(this.guildId, this.settings.botToken);
 }

 static async fetch(
  plugin: VerificationPlugin,
  guildId: string,
  activeOnly = true,
 ): Promise<Verification | null> {
  const settings = await plugin.client.db.client.verificationSetting.findFirst({
   where: activeOnly ? { guild: guildId, active: true } : { guild: guildId },
  });
  return settings ? new Verification(plugin, settings) : null;
 }

 async startCaptcha(cmd: APIMessageComponentInteraction) {
  if (!cmd.member) return;
  const t = await this.plugin.t(this.guildId);

  if (this.settings.verifiedRole && cmd.member.roles.includes(this.settings.verifiedRole)) {
   ephemeralNote.call(this.plugin, cmd, t.alreadyVerified());
   await this.removeRoles(cmd.member.user.id, cmd.member.roles, t);
   return;
  }

  this.logStart(cmd.member.user.id, t);

  const { CaptchaGenerator } = await import('captcha-canvas');
  const captcha = new CaptchaGenerator({ height: 200, width: 600 });
  captcha.setCaptcha({ characters: captchaLength, size: 50 });
  captcha.setTrace({ size: 2, opacity: 3 });
  const image = captcha.generateSync();

  await this.client.cache.cacheDb.set(
   captchaKey(this.guildId, cmd.member.user.id, cmd.id),
   captcha.text,
   'EX',
   captchaTtlSeconds,
  );

  const guild = await this.client.cache.guilds.get(this.guildId);

  const container = new ContainerBuilder()
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
     `### ${t.title()}\n${t.welcome({ guild: guild?.name ?? '' })}`,
    ),
   )
   .addMediaGalleryComponents(
    new MediaGalleryBuilder().addItems(
     new MediaGalleryItemBuilder().setURL(`attachment://${captchaFileName}`),
    ),
   )
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`**${t.hint()}**\n${t.hintText()}`),
   )
   .addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
     new ButtonBuilder()
      .setStyle(ButtonStyle.Success)
      .setCustomId(this.plugin.getRoute(VerificationRoute.EnterCode, cmd.id))
      .setLabel(t.enterCode()),
    ),
   );

  await new MessagePayload(this.client, { origin, reason: 'Verification captcha' })
   .setFlags(MessageFlags.Ephemeral | MessageFlags.IsComponentsV2)
   .setComponents([container.toJSON()])
   .setFiles([{ name: captchaFileName, data: image, contentType: 'image/png' }])
   .reply(cmd);
 }

 async openModal(cmd: APIMessageComponentInteraction) {
  if (!cmd.member) return;
  const t = await this.plugin.t(this.guildId);

  const [, captchaId] = cmd.data.custom_id.split('_');
  const solution = await this.client.cache.cacheDb.get(
   captchaKey(this.guildId, cmd.member.user.id, captchaId),
  );
  if (!solution) {
   ephemeralNote.call(this.plugin, cmd, t.expired());
   return;
  }

  await this.client.getBaseAPI().interactions.createModal(
   cmd.id,
   cmd.token,
   {
    custom_id: this.plugin.getRoute(VerificationRoute.Submit, captchaId),
    title: t.verify(),
    components: [
     new ActionRowBuilder<TextInputBuilder>()
      .addComponents(
       new TextInputBuilder()
        .setCustomId(codeInputId)
        .setLabel(t.enterCode())
        .setStyle(TextInputStyle.Short)
        .setMinLength(captchaLength)
        .setMaxLength(captchaLength)
        .setRequired(true),
      )
      .toJSON(),
    ],
   },
   { origin, reason: 'Verification code modal' },
  );
 }

 async submit(cmd: APIModalSubmitInteraction) {
  if (!cmd.member) return;
  const t = await this.plugin.t(this.guildId);

  const [, captchaId] = cmd.data.custom_id.split('_');
  const key = captchaKey(this.guildId, cmd.member.user.id, captchaId);
  const solution = await this.client.cache.cacheDb.get(key);
  await this.client.cache.cacheDb.del(key);

  if (!solution) {
   await this.updateNote(cmd, t.expired());
   return;
  }

  const value = findModalValue(cmd.data.components, codeInputId) ?? '';
  if (value.toLowerCase() !== solution.toLowerCase()) {
   await this.updateNote(cmd, t.wrongInput());
   return;
  }

  await this.plugin.kicks.disarm(this.guildId, cmd.member.user.id);
  await this.updateNote(cmd, t.finished());
  await this.removeRoles(cmd.member.user.id, cmd.member.roles, t);
  await this.addRoles(cmd.member.user.id, cmd.member.roles, t);
 }

 async bypass(cmd: APIChatInputApplicationCommandInteraction) {
  const t = await this.plugin.t(this.guildId);
  const option = cmd.data.options?.find((entry) => entry.name === VerificationOption.User);
  const userId = option?.type === ApplicationCommandOptionType.User ? option.value : null;
  const member = userId ? cmd.data.resolved?.members?.[userId] : undefined;

  if (!userId || !member) {
   ephemeralNote.call(this.plugin, cmd, t.bypass.memberNotFound());
   return;
  }

  if (this.isVerified(member.roles)) {
   ephemeralNote.call(this.plugin, cmd, t.bypass.alreadyVerified({ user: userId }));
   return;
  }

  const failures = [
   await this.removeRoles(userId, member.roles, t),
   await this.addRoles(userId, member.roles, t),
  ].filter((failure) => failure !== null);

  if (failures.length) {
   ephemeralNote.call(
    this.plugin,
    cmd,
    t.bypass.rolesFailed({
     user: userId,
     error: failures.map((failure) => failure.errorMessage ?? '').join(', '),
    }),
   );
   return;
  }

  await this.plugin.kicks.disarm(this.guildId, userId);
  ephemeralNote.call(this.plugin, cmd, t.bypass.success({ user: userId }));
  await this.log(
   t.log.bypassed(),
   t.log.bypass({ user: userId, executor: cmd.member?.user.id ?? '' }),
   Colors.Success,
  );
 }

 private isVerified(roles: string[]) {
  const { pendingRole, verifiedRole } = this.settings;
  if (!verifiedRole || !roles.includes(verifiedRole)) return false;
  return !pendingRole || !roles.includes(pendingRole);
 }

 async publishPanel(): Promise<{ outcome: PanelOutcome; messageId: string | null }> {
  const { channel } = this.settings;
  if (!channel) return { outcome: PanelOutcome.NoChannel, messageId: null };

  const t = await this.plugin.t(this.guildId);
  const api = await this.api();
  const message = await api.channels.createMessage(
   channel,
   (await this.panelPayload(t)).getAPIPayload(),
   { origin, reason: 'Verification panel' },
  );
  if (message instanceof RequestHandlerError) {
   return { outcome: PanelOutcome.Failed, messageId: null };
  }

  await this.client.db.client.verificationSetting.update({
   where: { id: this.settings.id },
   data: { panelMessage: message.id },
  });

  return { outcome: PanelOutcome.Posted, messageId: message.id };
 }

 async postPanel(cmd: APIMessageComponentInteraction) {
  const t = await this.plugin.t(this.guildId);
  const { outcome } = await this.publishPanel();
  ephemeralNote.call(this.plugin, cmd, panelNotes[outcome](t));
 }

 private async panelPayload(t: Translator) {
  const payload = new MessagePayload(this.client, { origin, reason: 'Verification panel' });
  const saved = await resolveSavedContent.call(
   this.client,
   this.guildId,
   designRefs(this.settings, panelDesignColumns),
  );

  if (saved?.components) {
   const components = interpolate(saved.components, await this.panelVars(saved.components));

   return payload
    .setFlags(MessageFlags.IsComponentsV2)
    .setComponents(hasVerifyButton(components) ? components : [...components, this.verifyRow(t)]);
  }

  if (saved?.embed) {
   return payload
    .setEmbeds([interpolate(saved.embed, await this.panelVars(saved.embed))])
    .setComponents([this.verifyRow(t)]);
  }

  return payload.setFlags(MessageFlags.IsComponentsV2).setComponents([this.defaultPanel(t)]);
 }

 private async panelVars(template: unknown) {
  return {
   ...(await serverVars.call(this.plugin, this.guildId)),
   ...(await memberCountVars.call(this.plugin, this.guildId, template)),
  };
 }

 private verifyButton(t: Translator) {
  return new ButtonBuilder()
   .setStyle(ButtonStyle.Primary)
   .setCustomId(this.plugin.getRoute(VerificationRoute.Verify))
   .setLabel(t.verify());
 }

 private verifyRow(t: Translator): APIMessageTopLevelComponent {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(this.verifyButton(t)).toJSON();
 }

 private defaultPanel(t: Translator): APIMessageTopLevelComponent {
  return new ContainerBuilder()
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`### ${t.title()}\n${t.panelText()}`),
   )
   .addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(this.verifyButton(t)),
   )
   .toJSON();
 }

 private logStart(userId: string, t: Translator) {
  void this.log(t.log.started(), t.log.start({ user: userId }), Colors.Loading);
 }

 private async log(heading: string, line: string, color: number) {
  const { logChannel } = this.settings;
  if (!logChannel) return;

  const container = new ContainerBuilder()
   .setAccentColor(color)
   .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${heading}
${line}`));

  const api = await this.api();
  const res = await api.channels.createMessage(
   logChannel,
   {
    flags: MessageFlags.IsComponentsV2,
    components: [container.toJSON()],
    allowed_mentions: { parse: [] },
   },
   { origin, reason: 'Verification log' },
  );
  if (res instanceof RequestHandlerError) this.plugin.nonFatalError(res, 'verification log');
 }

 private async removeRoles(userId: string, roles: string[], t: Translator) {
  const { pendingRole } = this.settings;
  if (!pendingRole || !roles.includes(pendingRole)) return null;

  const api = await this.api();
  const res = await api.guilds.removeRoleFromMember(this.guildId, userId, pendingRole, {
   origin,
   reason: t.log.finished(),
  });
  if (!(res instanceof RequestHandlerError)) return null;

  this.plugin.nonFatalError(res, 'remove pending role');
  return res;
 }

 private async addRoles(userId: string, roles: string[], t: Translator) {
  const { verifiedRole } = this.settings;
  if (!verifiedRole || roles.includes(verifiedRole)) return null;

  const api = await this.api();
  const res = await api.guilds.addRoleToMember(this.guildId, userId, verifiedRole, {
   origin,
   reason: t.log.finished(),
  });
  if (!(res instanceof RequestHandlerError)) return null;

  this.plugin.nonFatalError(res, 'add verified role');
  return res;
 }

 private async updateNote(cmd: APIModalSubmitInteraction, content: string) {
  const res = await this.client.getBaseAPI().interactions.updateMessage(
   cmd.id,
   cmd.token,
   {
    components: [new TextDisplayBuilder().setContent(content).toJSON()],
    attachments: [],
   },
   { origin, reason: 'Verification result' },
  );
  if (res instanceof RequestHandlerError) this.plugin.nonFatalError(res, 'verification result');
 }
}
