import type { RUser } from '@ayako/utility';
import {
 ComponentType,
 type APIMessageTopLevelComponent,
 type APIUser,
} from 'discord-api-types/v10';

import type { GreetingConfig } from './welcomeConfig.js';

interface TextNode {
 type: ComponentType;
 content?: string;
 components?: TextNode[];
}

interface Mentioned {
 users: Set<string>;
 roles: Set<string>;
}

const none: Mentioned = { users: new Set(), roles: new Set() };

const textOf = (nodes: TextNode[]): string =>
 nodes
  .map((node) =>
   node.type === ComponentType.TextDisplay ? (node.content ?? '') : textOf(node.components ?? []),
  )
  .join('\n');

const idsIn = (text: string, pattern: RegExp): Set<string> =>
 new Set([...text.matchAll(pattern)].map((match) => match[1] ?? ''));

const mentionsIn = (components: APIMessageTopLevelComponent[]): Mentioned => {
 const text = textOf(components as TextNode[]);

 return { users: idsIn(text, /<@!?([0-9]+)>/g), roles: idsIn(text, /<@&([0-9]+)>/g) };
};

export const pingContent = (config: GreetingConfig, user: APIUser | RUser, mentioned = none) =>
 [
  config.pingJoin && !mentioned.users.has(user.id) ? `<@${user.id}>` : '',
  config.pingRoles
   .filter((r) => !mentioned.roles.has(r))
   .map((r) => `<@&${r}>`)
   .join(' '),
  config.pingUsers
   .filter((u) => !mentioned.users.has(u))
   .map((u) => `<@${u}>`)
   .join(' '),
 ]
  .filter((p) => p.length)
  .join('\n');

export const withPings = (
 components: APIMessageTopLevelComponent[],
 config: GreetingConfig,
 user: APIUser | RUser,
): APIMessageTopLevelComponent[] => {
 const pings = pingContent(config, user, mentionsIn(components));

 return pings ? [{ type: ComponentType.TextDisplay, content: pings }, ...components] : components;
};
