import { GifSize } from '@ayako/database';
import {
 ComponentType,
 MessageFlags,
 type APIActionRowComponent,
 type APIComponentInContainer,
 type APIComponentInMessageActionRow,
 type APIContainerComponent,
 type APIEmbed,
 type APIMediaGalleryComponent,
 type APIMessageTopLevelComponent,
 type APITextDisplayComponent,
} from 'discord-api-types/v10';

import { Colors } from '../../../Types/index.js';
import {
 countComponents,
 countText,
 messageComponentLimit,
 type CountableComponent,
} from '../../../Util/componentBudget.js';
import { RPRoute } from '../Classes/Routes.js';

export enum RPFormat {
 Embed = 'embed',
 Components = 'components',
}

export type RPReplyRow = APIActionRowComponent<APIComponentInMessageActionRow>;

export interface RPLink {
 text: string;
 source: string | null;
 gif: string | null;
}

export interface RPDesign {
 embed?: APIEmbed;
 components?: APIMessageTopLevelComponent[];
 gifPlaced: boolean;
}

export interface RPLayout {
 mention: boolean;
 links: number[];
 row: boolean;
}

export interface RPPrevious {
 embeds?: APIEmbed[];
 components?: APIMessageTopLevelComponent[];
}

export interface RPSurfaceInput {
 format: RPFormat;
 link: RPLink;
 size: GifSize;
 sourceLabel: string;
 mention: string;
 row: RPReplyRow | null;
 previous?: RPPrevious;
 dropOldest?: boolean;
 design?: RPDesign | null;
 layout?: RPLayout | null;
}

export interface RPSurface {
 flags: MessageFlags | 0;
 content: string | null;
 embeds: APIEmbed[];
 components: APIMessageTopLevelComponent[];
 layout: RPLayout | null;
}

type Link = APIMessageTopLevelComponent[];
type AnyNode = APIMessageTopLevelComponent | APIComponentInContainer;

const linkCap = 9;
const textLimit = 4000;

export const slotRoutes: string[] = [RPRoute.Slot1, RPRoute.Slot2, RPRoute.Slot3];

export const formatForSize = (size: GifSize): RPFormat =>
 (size === GifSize.Large ? RPFormat.Components : RPFormat.Embed);

export const formatForNew = (size: GifSize, design: RPDesign | null | undefined): RPFormat => {
 if (design?.components) return RPFormat.Components;
 if (design?.embed) return RPFormat.Embed;
 return formatForSize(size);
};

export const formatOfMessage = (message: { flags?: number }): RPFormat =>
 ((message.flags ?? 0) & MessageFlags.IsComponentsV2 ? RPFormat.Components : RPFormat.Embed);

const previousContainers = (previous?: RPPrevious): APIContainerComponent[] =>
 (previous?.components ?? []).filter(
  (c): c is APIContainerComponent => c.type === ComponentType.Container,
 );

export const previousLinks = (format: RPFormat, previous?: RPPrevious): number =>
 (format === RPFormat.Embed
  ? (previous?.embeds?.length ?? 0)
  : previousContainers(previous).length);

const chain = <T>(fresh: T, previous: T[], dropOldest = false): T[] =>
 [fresh, ...(dropOldest ? previous.slice(0, -1) : previous)].slice(0, linkCap);

const text = (content: string): APITextDisplayComponent => ({
 type: ComponentType.TextDisplay,
 content,
});

const gallery = (url: string): APIMediaGalleryComponent => ({
 type: ComponentType.MediaGallery,
 items: [{ media: { url } }],
});

const gifFields = (gif: string | null, size: GifSize): Partial<APIEmbed> => {
 if (!gif) return {};
 return size === GifSize.Large ? { image: { url: gif } } : { thumbnail: { url: gif } };
};

const defaultEmbed = ({ link, size, sourceLabel }: RPSurfaceInput): APIEmbed => ({
 color: Colors.Base,
 description: link.text,
 ...gifFields(link.gif, size),
 ...(link.source ? { footer: { text: `${sourceLabel} ${link.source}` } } : {}),
});

const embedLink = (input: RPSurfaceInput): APIEmbed =>
 (input.design?.embed
  ? {
     ...input.design.embed,
     ...(input.design.gifPlaced ? {} : gifFields(input.link.gif, input.size)),
    }
  : defaultEmbed(input));

const containerLink = ({ link, sourceLabel }: RPSurfaceInput): APIContainerComponent => ({
 type: ComponentType.Container,
 components: [
  text(link.source ? `${link.text}\n-# ${sourceLabel} ${link.source}` : link.text),
  ...(link.gif ? [gallery(link.gif)] : []),
 ],
});

const withoutRows = (container: APIContainerComponent): APIContainerComponent => ({
 ...container,
 components: container.components.filter((c) => c.type !== ComponentType.ActionRow),
});

const rowAtBottom = (
 containers: APIContainerComponent[],
 row: RPReplyRow | null,
): APIContainerComponent[] =>
 (row
  ? containers.map((c, index) =>
     (index === containers.length - 1 ? { ...c, components: [...c.components, row] } : c),
    )
  : containers);

const customIdOf = (component: object): string | undefined =>
 ('custom_id' in component && typeof component.custom_id === 'string'
  ? component.custom_id
  : undefined);

const isSlotId = (id: string | undefined): boolean =>
 !!id && (id === RPRoute.More || slotRoutes.includes(id));

const isSlotRow = (component: AnyNode): boolean =>
 component.type === ComponentType.ActionRow &&
 (component as RPReplyRow).components.some((c) => isSlotId(customIdOf(c)));

const extractSlotRow = (
 components: Link,
): { link: Link; row: RPReplyRow | null; inContainer: boolean } => {
 const topRow = components.find(isSlotRow);
 if (topRow) {
  return {
   link: components.filter((c) => c !== topRow),
   row: topRow as RPReplyRow,
   inContainer: false,
  };
 }

 const index = components.findIndex(
  (c) => c.type === ComponentType.Container && c.components.some(isSlotRow),
 );
 if (index < 0) return { link: components, row: null, inContainer: true };

 const container = components[index] as APIContainerComponent;
 const row = container.components.find(isSlotRow) as RPReplyRow;
 const link = components.map((c, i) =>
  (i === index ? { ...container, components: container.components.filter((x) => x !== row) } : c),
 );

 return { link, row, inContainer: true };
};

const resolveRow = (slots: RPReplyRow | null, live: RPReplyRow | null): RPReplyRow | null => {
 if (!slots) return live;

 const liveButtons = live?.components ?? [];
 const reacts = liveButtons.filter((c) => customIdOf(c)?.startsWith(`${RPRoute.React}_`));
 const other = liveButtons.find((c) => customIdOf(c)?.startsWith(RPRoute.More));
 const components = slots.components.flatMap((c) => {
  const id = customIdOf(c);
  if (id === RPRoute.More) return other ? [other] : [];

  const slot = id ? slotRoutes.indexOf(id) : -1;
  if (slot >= 0) return reacts[slot] ? [reacts[slot]] : [];
  return [c];
 });

 return components.length ? { ...slots, components } : null;
};

const stripRow = (row: RPReplyRow): RPReplyRow | null => {
 const components = row.components.filter((c) => customIdOf(c) === undefined);
 return components.length ? { ...row, components } : null;
};

const stripNode = (node: AnyNode): AnyNode[] => {
 if (node.type === ComponentType.ActionRow) {
  const row = stripRow(node as RPReplyRow);
  return row ? [row] : [];
 }
 if (node.type === ComponentType.Section) {
  return customIdOf(node.accessory) ? node.components : [node];
 }
 if (node.type === ComponentType.Container) {
  return [
   { ...node, components: node.components.flatMap(stripNode) as APIComponentInContainer[] },
  ];
 }
 return [node];
};

const stripLink = (link: Link): Link => link.flatMap(stripNode) as Link;

const previousDesignLinks = (previous?: RPPrevious, layout?: RPLayout | null): Link[] => {
 if (!layout) return previousContainers(previous).map((c) => [c]);

 const body = (previous?.components ?? []).slice(
  layout.mention ? 1 : 0,
  layout.row ? -1 : undefined,
 );
 const starts = layout.links.map((_size, index) =>
  layout.links.slice(0, index).reduce((sum, size) => sum + size, 0),
 );

 return layout.links
  .map((size, index) => body.slice(starts[index], starts[index] + size))
  .filter((part) => part.length > 0);
};

const placeRow = (
 components: Link,
 row: RPReplyRow | null,
 inContainer: boolean,
): { components: Link; bottom: boolean } => {
 if (!row) return { components, bottom: false };

 const last = inContainer
  ? components.map((c) => c.type).lastIndexOf(ComponentType.Container)
  : -1;
 if (last < 0) return { components: [...components, row], bottom: true };

 return {
  components: components.map((c, index) =>
   (index === last && c.type === ComponentType.Container
    ? { ...c, components: [...c.components, row] }
    : c),
  ),
  bottom: false,
 };
};

const fits = (components: Link): boolean =>
 countComponents(components as CountableComponent[]) <= messageComponentLimit &&
 countText(components as CountableComponent[]) <= textLimit;

const assembleDesign = (
 input: RPSurfaceInput,
 links: Link[],
 row: RPReplyRow | null,
 inContainer: boolean,
): { components: Link; layout: RPLayout } => {
 const head = input.mention ? [text(input.mention)] : [];
 const placed = placeRow([...head, ...links.flat()], row, inContainer);

 return {
  components: placed.components,
  layout: {
   mention: !!input.mention,
   links: links.map((part) => part.length),
   row: placed.bottom,
  },
 };
};

const designSurface = (input: RPSurfaceInput, design: Link): RPSurface => {
 const fresh = extractSlotRow(design);
 const freshLink =
  input.design?.gifPlaced || !input.link.gif ? fresh.link : [...fresh.link, gallery(input.link.gif)];
 const row = resolveRow(fresh.row, input.row);
 const all = chain(
  freshLink,
  previousDesignLinks(input.previous, input.layout).map(stripLink),
  input.dropOldest,
 );
 const kept = all.findLastIndex(
  (_part, index) =>
   index === 0 || fits(assembleDesign(input, all.slice(0, index + 1), row, fresh.inContainer).components),
 );
 const assembled = assembleDesign(input, all.slice(0, kept + 1), row, fresh.inContainer);

 return {
  flags: MessageFlags.IsComponentsV2,
  content: null,
  embeds: [],
  components: assembled.components,
  layout: assembled.layout,
 };
};

const defaultComponentsSurface = (input: RPSurfaceInput): RPSurface => {
 const containers = rowAtBottom(
  chain(
   containerLink(input),
   previousContainers(input.previous).map(withoutRows),
   input.dropOldest,
  ),
  input.row,
 );

 return {
  flags: MessageFlags.IsComponentsV2,
  content: null,
  embeds: [],
  components: input.mention ? [text(input.mention), ...containers] : containers,
  layout: null,
 };
};

const surfaces: Record<RPFormat, (input: RPSurfaceInput) => RPSurface> = {
 [RPFormat.Embed]: (input) => ({
  flags: 0,
  content: input.mention,
  embeds: chain(embedLink(input), input.previous?.embeds ?? [], input.dropOldest),
  components: input.row ? [input.row] : [],
  layout: null,
 }),
 [RPFormat.Components]: (input) =>
  (input.design?.components
   ? designSurface(input, input.design.components)
   : defaultComponentsSurface(input)),
};

export const renderSurface = (input: RPSurfaceInput): RPSurface => surfaces[input.format](input);
