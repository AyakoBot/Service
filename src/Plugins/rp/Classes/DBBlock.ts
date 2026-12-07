import {
 ensureRPBlock,
 setRPBlock,
 unblockRP,
 type RPBlockRow,
 type RPBlockScope,
} from '@ayako/utility';
import type {
 APIChatInputApplicationCommandInteraction,
 APIMessageComponentInteraction,
 APIMessageComponentSelectMenuInteraction,
} from 'discord-api-types/v10';

import type Client from '../../../Classes/Client.js';
import type RPPlugin from '../Plugin.js';

export { GLOBAL_TARGET } from '@ayako/utility';

export default abstract class DBBlock {
 plugin: RPPlugin;
 userId: string;
 targetId: string;
 protected client: Client;

 constructor(plugin: RPPlugin, userId: string, targetId: string) {
  this.client = plugin.client;
  this.plugin = plugin;
  this.userId = userId;
  this.targetId = targetId;
 }

 protected ensure(): Promise<RPBlockRow> {
  return ensureRPBlock.call(this.client.db.client, this.userId, this.targetId);
 }

 block(_cmd: APIChatInputApplicationCommandInteraction): Promise<RPBlockRow> {
  return this.ensure();
 }

 toggleCommands(
  _cmd: APIMessageComponentSelectMenuInteraction,
  commands: string[] | RPBlockScope,
 ): Promise<RPBlockRow | null> {
  return setRPBlock.call(this.client.db.client, this.userId, this.targetId, commands);
 }

 unblock(
  _cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction,
 ): Promise<boolean> {
  return unblockRP.call(this.client.db.client, this.userId, this.targetId);
 }
}
