import type { BridgeBindingGroup, BridgePlaceholderGroup } from '@ayako/utility';

import { mediaPlaceholders } from '../../../Util/mediaPlaceholders.js';
import { placeholderGroups } from '../../../Util/placeholderReference.js';
import type SettingsPlugin from '../Plugin.js';

import { componentBuilderOf } from './bridgeDesigns.js';

export async function placeholders(
 this: SettingsPlugin,
 guildId: string,
): Promise<BridgePlaceholderGroup[]> {
 const live = new Set(
  this.client.plugins.filter((p) => p.isLiveFor(guildId)).map((p) => p.settingName),
 );
 const groups = await placeholderGroups.call(this.client, undefined, guildId);

 return groups
  .filter((group) => live.has(group.setting))
  .map((group) => ({
   setting: group.setting,
   name: group.name,
   placeholders: group.placeholders,
   media: group.placeholders.filter((p) => mediaPlaceholders.includes(p)),
  }));
}

export async function bindings(
 this: SettingsPlugin,
 guildId: string,
): Promise<BridgeBindingGroup[]> {
 const registry = componentBuilderOf.call(this, guildId).bindings;

 return Promise.all(
  registry.systems(guildId).map(async (system) => ({
   setting: system.settingName,
   name: system.name,
   actions: await Promise.all(
    (system.buttonActions ?? []).map(async (action) => ({
     route: action.route,
     label: await action.label(guildId),
     ...(action.choices
      ? {
         choices: (await registry.choices(guildId, { system, action })).map(({ label, value }) => ({
          label,
          value,
         })),
        }
      : {}),
    })),
   ),
  })),
 );
}
