import type { APIChatInputApplicationCommandInteraction } from 'discord-api-types/v10';

import { RespondMode } from '../../../../Util/respondMode.js';
import { fleetContext } from '../../Util/context.js';
import { deferredPanel } from '../../Util/render.js';
import fleet from '../../Views/fleet.js';
import type HelpPlugin from '../../Plugin.js';

export default function (
 this: HelpPlugin,
 cmd: APIChatInputApplicationCommandInteraction,
): Promise<void> {
 return deferredPanel.call(this, cmd, true, RespondMode.Reply, async () => [
  fleet(await fleetContext.call(this, cmd)),
 ]);
}
