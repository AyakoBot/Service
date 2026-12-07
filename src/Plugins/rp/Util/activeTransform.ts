import type { FieldTransform } from '../../settings/SettingsSchema.js';
import { InstallOutcome } from '../Classes/CommandInstaller.js';
import type RPPlugin from '../Plugin.js';

export const activeTransform: FieldTransform = async (value, ctx) => {
 if (ctx.dryRun) return { value };
 const plugin = ctx.plugin as RPPlugin;

 if (!value) {
  await plugin.installer.uninstall(ctx.guildId);
  return { value };
 }

 const outcome = await plugin.installer.install(ctx.guildId);
 if (outcome === InstallOutcome.Installed) return { value };

 const t = await plugin.t(ctx.guildId);
 return {
  error:
   outcome === InstallOutcome.CapReached ? t.manager.dailyCap() : t.manager.installFailed(),
 };
};
