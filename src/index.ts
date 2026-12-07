/* eslint-disable no-console */
import { inspect } from 'node:util';

import { getPathFromError, logger } from '@ayako/utility';
import { config } from 'dotenv';
import 'longjohn';
import { scheduleJob } from 'node-schedule';
import { install } from 'source-map-support';

config({
 path: '../../.env',
 quiet: true,
});

// eslint-disable-next-line @typescript-eslint/naming-convention
const { default: Client } = await import('./Classes/Client.js');
const { default: pluginAFK } = await import('./Plugins/afk/Plugin.js');
const { default: pluginFilterScraper } = await import('./Plugins/filterScraper/Plugin.js');
const { default: pluginSettings } = await import('./Plugins/settings/Plugin.js');
const { default: pluginCustomClients } = await import('./Plugins/customClients/Plugin.js');
const { default: pluginTicketing } = await import('./Plugins/ticketing/Plugin.js');
const { default: pluginEval } = await import('./Plugins/eval/Plugin.js');
const { default: pluginEmbedBuilder } = await import('./Plugins/embedBuilder/Plugin.js');
const { default: pluginComponentBuilder } = await import('./Plugins/componentBuilder/Plugin.js');
const { default: pluginInfo } = await import('./Plugins/info/Plugin.js');
const { default: pluginWelcome } = await import('./Plugins/welcome/Plugin.js');
const { default: syncCustomBotCommands } = await import('./Util/syncCustomBotCommands.js');
const { default: pluginReminders } = await import('./Plugins/reminders/Plugin.js');
const { default: pluginCustomRoles } = await import('./Plugins/customRoles/Plugin.js');
const { default: pluginEconomy } = await import('./Plugins/economy/Plugin.js');
const { default: pluginConfessions } = await import('./Plugins/confessions/Plugin.js');
const { default: pluginBumpReminders } = await import('./Plugins/bumpReminders/Plugin.js');
const { default: pluginGiveaways } = await import('./Plugins/giveaways/Plugin.js');
const { default: pluginVerification } = await import('./Plugins/verification/Plugin.js');
const { default: pluginRP } = await import('./Plugins/rp/Plugin.js');
const { default: pluginBoosters } = await import('./Plugins/boosters/Plugin.js');
const { default: pluginSuggestions } = await import('./Plugins/suggestions/Plugin.js');
const { default: pluginHelp } = await import('./Plugins/help/Plugin.js');

console.log('+++++++++++++++++ Welcome to Ayako +++++++++++++++++');
console.log('+       Restart all Clusters with "restart"        +');
console.log('+                  Arguments:                      +');
console.log('+ --log-level=<silent|error|warn|info|debug|silly> +');
console.log('+            --silent --dev --register             +');
console.log('++++++++++++++++++++++++++++++++++++++++++++++++++++');

logger.log('[Startup] Service starting');
logger.debug('[Startup] Process arguments:', process.argv.join(' '));
logger.silly('[Startup] Environment loaded via dotenv');

logger.debug('[Startup] Installing source-map-support');
install({
 handleUncaughtExceptions: process.argv.includes('--log-level=debug'),
 environment: 'node',
 emptyCacheBetweenOperations: process.argv.includes('--log-level=debug'),
});
logger.silly(
 '[Startup] Source-map-support installed with uncaughtExceptions:',
 process.argv.includes('--log-level=debug'),
);

logger.debug('[Startup] Registering scheduled jobs');
scheduleJob(getPathFromError(new Error()), '*/10 * * * *', async () => {
 logger.log(`=> Current Date: ${new Date().toLocaleString()}`);
});
logger.silly('[Startup] Scheduled job registered: heartbeat every 10 minutes');

logger.log('[Startup] Creating Client instance');
const client = new Client();

logger.log('[Startup] Registering plugins');
client.registerPlugin(pluginAFK);
client.registerPlugin(pluginFilterScraper);
client.registerPlugin(pluginSettings);
client.registerPlugin(pluginCustomClients);
client.registerPlugin(pluginTicketing);
client.registerPlugin(pluginEval);
client.registerPlugin(pluginEmbedBuilder);
client.registerPlugin(pluginComponentBuilder);
client.registerPlugin(pluginInfo);
client.registerPlugin(pluginWelcome);
client.registerPlugin(pluginReminders);
client.registerPlugin(pluginCustomRoles);
client.registerPlugin(pluginEconomy);
client.registerPlugin(pluginConfessions);
client.registerPlugin(pluginBumpReminders);
client.registerPlugin(pluginGiveaways);
client.registerPlugin(pluginVerification);
client.registerPlugin(pluginRP);
client.registerPlugin(pluginBoosters);
client.registerPlugin(pluginSuggestions);
client.registerPlugin(pluginHelp);

client.plugins.find((p) => p.name === 'Filter Scraper')?.disable();

logger.log('[Startup] Syncing application emojis');
await client.emojis.init();
logger.log('[Startup] Application emojis synced');

logger.log('[Startup] Syncing custom bot commands');
await syncCustomBotCommands.call(client);
logger.log('[Startup] Custom bot commands synced');

client.messageDeletes
 .reconcile()
 .catch((error: Error) => logger.error('[Startup] Scheduled message deletes failed:', error));
client.sendMessageCache
 .reconcile()
 .catch((error: Error) => logger.error('[Startup] Scheduled message merges failed:', error));

client.plugins.forEach((plugin) => {
 plugin.onReady?.().catch((error: Error) => plugin.nonFatalError(error, 'onReady'));
});

process.on('SIGINT', () => {
 logger.log('[Shutdown] Received SIGINT signal');
 logger.debug('[Shutdown] Gracefully shutting down');
 process.exit(0);
});

process.on('SIGTERM', () => {
 logger.log('[Shutdown] Received SIGTERM signal');
 logger.debug('[Shutdown] Gracefully shutting down');
 process.exit(0);
});

process.on('uncaughtException', (error) => {
 logger.error('[Process] Uncaught exception:');
 logger.error(inspect(error, { depth: null }));
});

process.on('unhandledRejection', (reason) => {
 logger.error('[Process] Unhandled rejection');
 logger.error(inspect(reason, { depth: null }));
});
