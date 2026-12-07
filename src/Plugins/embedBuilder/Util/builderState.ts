/* eslint-disable @typescript-eslint/naming-convention */
import {
 ComponentType,
 type APIActionRowComponent,
 type APIComponentInMessageActionRow,
 type APIEmbed,
 type APIMessageTopLevelComponent,
 type APIStringSelectComponent,
} from 'discord-api-types/v10';

import parseUrl from '../../../Util/parseHttpUrl.js';
import { EmbedProperty, fieldLimit, propertyLengths } from '../Classes/Properties.js';
import { EmbedBuilderRoute } from '../Classes/Routes.js';

import { blank } from './applyProperty.js';

enum MarkerParam {
 Builder = 'isEmbedBuilder',
 Exec = 'exec',
 WebhookName = 'wn',
 WebhookAvatar = 'wa',
 Placeholder = 'builderPlaceholder',
}

const markerBase = 'https://ayakobot.com/';

export const placeholderUrl = (): string => {
 const url = new URL(markerBase);
 url.searchParams.set(MarkerParam.Placeholder, 'true');
 return url.toString();
};

const isPlaceholder = (embed: APIEmbed): boolean => {
 if (!embed.url) return false;
 try {
  return new URL(embed.url).searchParams.get(MarkerParam.Placeholder) === 'true';
 } catch {
  return false;
 }
};

export interface BuilderMarker {
 execId: string;
 webhookName?: string;
 webhookAvatar?: string;
}

export interface BuilderMessageLike {
 embeds?: APIEmbed[];
 components?: APIMessageTopLevelComponent[];
}

export const markerUrlLimit = 2048;

export const buildMarkerUrl = (marker: BuilderMarker): string => {
 const url = new URL(markerBase);
 url.searchParams.set(MarkerParam.Builder, 'true');
 url.searchParams.set(MarkerParam.Exec, marker.execId);
 if (marker.webhookName) url.searchParams.set(MarkerParam.WebhookName, marker.webhookName);
 if (marker.webhookAvatar) url.searchParams.set(MarkerParam.WebhookAvatar, marker.webhookAvatar);
 return url.toString();
};

export const parseMarker = (msg: BuilderMessageLike): BuilderMarker | null => {
 const raw = msg.embeds?.[0]?.url;
 if (!raw) return null;

 let url: URL;
 try {
  url = new URL(raw);
 } catch {
  return null;
 }

 if (url.searchParams.get(MarkerParam.Builder) !== 'true') return null;
 const execId = url.searchParams.get(MarkerParam.Exec);
 if (!execId) return null;

 return {
  execId,
  webhookName: url.searchParams.get(MarkerParam.WebhookName) ?? undefined,
  webhookAvatar: url.searchParams.get(MarkerParam.WebhookAvatar) ?? undefined,
 };
};

export const getWipEmbed = (msg: BuilderMessageLike): APIEmbed => {
 const embed = msg.embeds?.[1];
 if (!embed || isPlaceholder(embed)) return {};
 const clone = structuredClone(embed);
 if (clone.description === blank) delete clone.description;
 return clone;
};

const findSelect = (
 msg: BuilderMessageLike,
 route: EmbedBuilderRoute,
): APIStringSelectComponent | null => {
 for (const row of msg.components ?? []) {
  if (row.type !== ComponentType.ActionRow) continue;
  const rowComponents = (row as APIActionRowComponent<APIComponentInMessageActionRow>).components;
  for (const component of rowComponents) {
   if (component.type !== ComponentType.StringSelect) continue;
   if (!component.custom_id.startsWith(route)) continue;
   return component;
  }
 }
 return null;
};

const selectedValue = (select: APIStringSelectComponent | null): string | null =>
 select?.options.find((option) => option.default)?.value ?? null;

export const getSelectedField = (msg: BuilderMessageLike): number | null => {
 const value = selectedValue(findSelect(msg, EmbedBuilderRoute.Field));
 if (value === null || !/^\d+$/.test(value)) return null;
 return Number(value);
};

export const getSelectedProperty = (msg: BuilderMessageLike): EmbedProperty | null => {
 const value = selectedValue(findSelect(msg, EmbedBuilderRoute.Property));
 if (!value) return null;
 return (Object.values(EmbedProperty) as string[]).includes(value)
  ? (value as EmbedProperty)
  : null;
};

export const isSendable = (embed: APIEmbed): boolean =>
 Boolean(
  embed.title ||
  embed.description ||
  embed.author?.name ||
  embed.thumbnail?.url ||
  embed.image?.url ||
  embed.footer?.text ||
  embed.fields?.length,
 );

export const embedTextLimit = 6000;

const embedTextLength = (embed: APIEmbed): number =>
 [
  embed.title,
  embed.description,
  embed.author?.name,
  embed.footer?.text,
  ...(embed.fields ?? []).flatMap((field) => [field.name, field.value]),
 ].reduce((total, text) => total + (text?.length ?? 0), 0);

export const withinEmbedLimits = (embed: APIEmbed): boolean =>
 embedTextLength(embed) <= embedTextLimit &&
 (embed.fields?.length ?? 0) <= fieldLimit &&
 (embed.title?.length ?? 0) <= (propertyLengths[EmbedProperty.Title] ?? Infinity) &&
 (embed.description?.length ?? 0) <= (propertyLengths[EmbedProperty.Description] ?? Infinity) &&
 (embed.author?.name.length ?? 0) <= (propertyLengths[EmbedProperty.AuthorName] ?? Infinity) &&
 (embed.footer?.text.length ?? 0) <= (propertyLengths[EmbedProperty.FooterText] ?? Infinity) &&
 (embed.fields ?? []).every(
  (field) =>
   field.name.length <= (propertyLengths[EmbedProperty.FieldName] ?? Infinity) &&
   field.value.length <= (propertyLengths[EmbedProperty.FieldValue] ?? Infinity),
 );

type ShapeCheck = (value: unknown) => boolean;

const isString: ShapeCheck = (value) => typeof value === 'string';
const isBoolean: ShapeCheck = (value) => typeof value === 'boolean';
const isColor: ShapeCheck = (value) =>
 Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 0xffffff;

const optional =
 (check: ShapeCheck): ShapeCheck =>
 (value) =>
  value === undefined || check(value);

const shaped =
 (shape: Record<string, ShapeCheck>): ShapeCheck =>
 (value) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.entries(shape).every(([key, check]) => check((value as Record<string, unknown>)[key]));

const media = optional(shaped({ url: isString }));

const embedShape = shaped({
 title: optional(isString),
 description: optional(isString),
 url: optional(isString),
 timestamp: optional(isString),
 color: optional(isColor),
 author: optional(
  shaped({ name: isString, url: optional(isString), icon_url: optional(isString) }),
 ),
 footer: optional(shaped({ text: isString, icon_url: optional(isString) })),
 image: media,
 thumbnail: media,
 fields: optional(
  (value) =>
   Array.isArray(value) &&
   value.every(shaped({ name: isString, value: isString, inline: optional(isBoolean) })),
 ),
});

export const isEmbedShape = (value: unknown): value is APIEmbed => embedShape(value);

export const withoutNulls = (value: unknown): unknown => {
 if (Array.isArray(value)) return value.map(withoutNulls);
 if (!value || typeof value !== 'object') return value;
 return Object.fromEntries(
  Object.entries(value)
   .filter(([, entry]) => entry !== null)
   .map(([key, entry]) => [key, withoutNulls(entry)]),
 );
};

export enum EmbedProblem {
 TooLong = 'tooLong',
 InvalidUrl = 'invalidUrl',
 EmptyField = 'emptyField',
}

const urlsOf = (embed: APIEmbed): (string | undefined)[] => [
 embed.url,
 embed.author?.url,
 embed.author?.icon_url,
 embed.footer?.icon_url,
 embed.image?.url,
 embed.thumbnail?.url,
];

export const embedProblem = (embed: APIEmbed): EmbedProblem | null => {
 if (!withinEmbedLimits(embed)) return EmbedProblem.TooLong;
 if (urlsOf(embed).some((url) => url !== undefined && !parseUrl(url))) {
  return EmbedProblem.InvalidUrl;
 }
 if (embed.fields?.some((field) => !field.name || !field.value)) return EmbedProblem.EmptyField;
 return null;
};
