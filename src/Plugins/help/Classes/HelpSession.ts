import { randomInt } from 'node:crypto';

import type { HelpTopic } from './Topics.js';

export enum HelpView {
 Home = 'home',
 Topic = 'topic',
 Command = 'command',
 Group = 'group',
 Leaf = 'leaf',
 Rp = 'rp',
 Settings = 'settings',
 Area = 'area',
}

export interface SessionEntry {
 view: HelpView;
 topic: HelpTopic | null;
 topicPage: number;
 path: string | null;
 group: string | null;
 area: string | null;
 page: number;
 notice: string | null;
}

export const blankSession: Readonly<SessionEntry> = Object.freeze({
 view: HelpView.Home,
 topic: null,
 topicPage: 1,
 path: null,
 group: null,
 area: null,
 page: 1,
 notice: null,
});

const sessionCap = 500;
const tokenBase = 36;
const tokenLength = 5;

export default class HelpSession {
 private sessions: Map<string, SessionEntry> = new Map();
 private counter: number = 0;
 private readonly token: string = randomInt(
  tokenBase ** (tokenLength - 1),
  tokenBase ** tokenLength,
 ).toString(tokenBase);

 create = (entry: SessionEntry): string => {
  this.counter += 1;

  const id = `${this.token}${this.counter.toString(tokenBase)}`;
  this.sessions.set(id, entry);

  if (this.sessions.size > sessionCap) {
   const leastRecentlyUsed = this.sessions.keys().next();

   if (!leastRecentlyUsed.done) this.sessions.delete(leastRecentlyUsed.value);
  }

  return id;
 };

 get = (id: string): SessionEntry | undefined => {
  const entry = this.sessions.get(id);

  if (!entry) return undefined;

  this.sessions.delete(id);
  this.sessions.set(id, entry);

  return entry;
 };

 update = (id: string, entry: SessionEntry): void => {
  if (this.sessions.delete(id)) this.sessions.set(id, entry);
 };
}
