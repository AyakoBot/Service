import type { RUser } from '@ayako/utility';
import { ComponentType, MessageFlags, type APIEmbed, type APIUser } from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import interpolate from '../../../Util/interpolate.js';
import { hasGifPlaceholder, unfilledMediaSlot } from '../../../Util/mediaSlots.js';
import { memberCountVars } from '../../../Util/memberCounts.js';
import {
 memberVars,
 serverVars,
 type PlaceholderVars,
} from '../../../Util/placeholderVars.js';
import { resolveSavedContent } from '../../../Util/savedRef.js';
import type { GreetingKind } from '../Classes/Enums.js';
import type WelcomePlugin from '../Plugin.js';

import { pickRandomGif } from './gifPool.js';
import { pingContent, withPings } from './greetingPings.js';
import { getGreetingConfig } from './welcomeConfig.js';

const buildVars = async function (
 this: WelcomePlugin,
 guildId: string,
 user: APIUser | RUser,
 gif: string | null,
 counts: PlaceholderVars,
): Promise<PlaceholderVars> {
 return {
  ...memberVars(user),
  ...(await serverVars.call(this, guildId)),
  ...counts,
  gif: gif ?? '',
 };
};

export default async function sendGreeting(
 this: WelcomePlugin,
 kind: GreetingKind,
 guildId: string,
 user: APIUser | RUser,
 force = false,
): Promise<boolean> {
 if (user.bot) return false;

 const row = await this.client.db.client.welcomeSetting.findUnique({ where: { id: guildId } });
 if (!row) return false;

 const config = getGreetingConfig(row, kind);
 if (!force && !config.active) return false;
 if (!config.channel) return false;

 const resolved = await resolveSavedContent.call(this.client, guildId, config.design);
 const gif = await pickRandomGif.call(this, guildId, kind);
 const template = resolved?.components ?? resolved?.embed;
 const counts = await memberCountVars.call(this, guildId, template, row.botToken);
 const vars = await buildVars.call(this, guildId, user, gif, counts);

 const unfilled = unfilledMediaSlot(template, vars);
 if (unfilled) {
  this.logger.warn(
   `[${kind}] guild ${guildId} places {{${unfilled}}} in a url field but it has no value;`,
   'falling back to the default message',
  );
 }
 const content = unfilled ? null : resolved;

 const payload = new MessagePayload(this.client, {
  origin: this.name,
  reason: `${kind} greeting`,
 })
  .setAPI(await this.getAPI(guildId, row.botToken))
  .setAllowedMentionsRoles(config.pingRoles)
  .setAllowedMentionsUsers([...(config.pingJoin ? [user.id] : []), ...config.pingUsers])
  .setSendTo([{ channel: config.channel, guildId }]);

 if (content?.components) {
  const usesGif = hasGifPlaceholder(content.components);
  const components = interpolate(content.components, vars);
  if (gif && !usesGif) {
   components.push({ type: ComponentType.MediaGallery, items: [{ media: { url: gif } }] });
  }
  payload.setComponents(withPings(components, config, user)).addFlags(MessageFlags.IsComponentsV2);
 } else {
  const t = await this.t(guildId);
  const embed: APIEmbed = content?.embed
   ? interpolate(content.embed, vars)
   : { description: t.defaults[kind](vars) };
  if (gif && !(content?.embed && hasGifPlaceholder(content.embed))) embed.image = { url: gif };
  payload.setEmbeds([embed]).setContent(pingContent(config, user) || null);
 }

 const sent = await payload.send();
 return sent.some((m) => !!m);
}
