import { GifSource, gifSelection, hardcodedGifs } from '../Constants/gifs.js';
import type RPPlugin from '../Plugin.js';

export interface GifResult {
 url?: string;
 animeName?: string;
}

const cacheSize = 10;
const refillDelay = 5_000;
const fetchTimeout = 1_000;
const maxAttempts = 10;

/* eslint-disable @typescript-eslint/naming-convention */
const fetchers: Record<GifSource, (category: string) => Promise<GifResult>> = {
 [GifSource.Neko]: async (category) => {
  const res = await fetch(`https://nekos.best/api/v2/${category}?amount=1`)
   .then((r) => (r.ok ? r.json() : null))
   .catch(() => null);
  const result = (res as { results?: { url: string; anime_name?: string }[] } | null)
   ?.results?.[0];
  return result ? { url: result.url, animeName: result.anime_name } : {};
 },
 [GifSource.Purr]: async (category) => {
  const type = Math.random() < 0.5 ? 'gif' : 'img';
  const res = await fetch(`https://purrbot.site/api/img/sfw/${category}/${type}`)
   .then((r) => (r.ok ? r.json() : null))
   .catch(() => null);
  const link = (res as { link?: string } | null)?.link;
  return link ? { url: link } : {};
 },
 [GifSource.Hardcoded]: async (category) => {
  const urls = hardcodedGifs[category] ?? [];
  return { url: urls[Math.floor(Math.random() * urls.length)] };
 },
};
/* eslint-enable @typescript-eslint/naming-convention */

export default class GifCache {
 plugin: RPPlugin;
 store = new Map<string, GifResult[]>();

 constructor(plugin: RPPlugin) {
  this.plugin = plugin;
 }

 get = async (commandName: string): Promise<GifResult> => {
  const candidates = gifSelection.filter((entry) => entry.triggers.includes(commandName));
  if (!candidates.length) return {};

  const entry = candidates[Math.floor(Math.random() * candidates.length)];
  return this.serve(entry.category, entry.sources);
 };

 private serve = async (category: string, sources: GifSource[]): Promise<GifResult> => {
  const raw = this.store.get(category) ?? [];
  const trimmed = raw.length > cacheSize ? raw.slice(raw.length - cacheSize) : raw;
  const filtered = trimmed.filter((entry) => entry.url?.length);
  this.store.set(category, filtered);

  if (filtered.length !== cacheSize) {
   setTimeout(() => {
    Array.from({ length: Math.abs(cacheSize - filtered.length) }).forEach(() => {
     this.getNew(category, sources);
    });
   }, refillDelay);

   return this.getNew(category, sources);
  }

  return filtered.shift() ?? {};
 };

 private getNew = async (
  category: string,
  sources: GifSource[],
  attempt = 0,
 ): Promise<GifResult> => {
  if (attempt >= maxAttempts) return {};

  const timeout = new Promise<GifResult>((resolve) => {
   setTimeout(() => resolve({}), fetchTimeout);
  });

  const result = await Promise.race([this.fetchFrom(category, sources), timeout]);
  if (!result.url) return this.getNew(category, sources, attempt + 1);

  const store = this.store.get(category) ?? this.store.set(category, []).get(category)!;
  store.push(result);

  return result;
 };

 private fetchFrom = async (category: string, sources: GifSource[]): Promise<GifResult> => {
  const source = sources[Math.floor(Math.random() * sources.length)];
  const result = await fetchers[source](category);

  if (result.url || sources.length <= 1) return result;

  return this.fetchFrom(
   category,
   sources.filter((candidate) => candidate !== source),
  );
 };
}
