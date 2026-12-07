import type { APIInteraction } from 'discord-api-types/v10';

import { appIdOf } from '../../../Util/appIdTokens.js';
import type RPPlugin from '../Plugin.js';

export default function (
 this: RPPlugin,
 cmd: Pick<APIInteraction, 'application_id' | 'guild_id'>,
): boolean {
 if (cmd.guild_id) return this.isLiveFor(cmd.guild_id);

 const rpApp = appIdOf(this.getPluginBotToken() ?? '');
 return !!rpApp && cmd.application_id === rpApp;
}
