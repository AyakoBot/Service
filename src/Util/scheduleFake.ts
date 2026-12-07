import { EventEmitter } from 'node:events';

export default class ScheduleFake extends EventEmitter {
 values = new Map<string, string>();
 ttls = new Map<string, number>();

 set = async (key: string, value: string, ...args: unknown[]) => {
  this.values.set(key, value);
  if (args[0] === 'EX') this.ttls.set(key, Number(args[1]));
  else this.ttls.delete(key);
  return 'OK';
 };

 get = async (key: string) => this.values.get(key) ?? null;

 del = async (...keys: string[]) =>
  keys.filter((key) => {
   this.ttls.delete(key);
   return this.values.delete(key);
  }).length;

 expiretime = async (key: string) => {
  if (this.ttls.has(key)) return 1;
  return this.values.has(key) ? -1 : -2;
 };

 call = async (_command: string, _cursor: string, _match: string, pattern: string) => {
  const prefix = pattern.replace(/\*$/, '');
  return ['0', [...this.values.keys()].filter((key) => key.startsWith(prefix))];
 };

 lapse = async (key: string) => {
  await this.del(`scheduled:${key}`);
 };

 expire = async (key: string) => {
  await this.lapse(key);
  this.emit('scheduleExpired', `scheduled:${key}`);
 };
}

export const settle = () =>
 new Promise((resolve) => {
  setImmediate(resolve);
 });
