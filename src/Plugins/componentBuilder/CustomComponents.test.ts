import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ComponentType } from 'discord-api-types/v10';

import { toMediaMarker } from '../../Util/mediaPlaceholders.js';
import { MessagePlaceholder } from '../../Util/messagePlaceholders.js';

import CustomComponents from './CustomComponents.js';

test('setComponents updates the row by id and stores media placeholders as typed', async () => {
 const updates: unknown[] = [];
 const client = {
  db: {
   client: {
    customComponents: {
     update: async (args: { data: unknown }) => {
      updates.push(args);
      return args.data;
     },
    },
   },
  },
 } as never;

 await new CustomComponents(client, 'g1', '123').setComponents([
  {
   type: ComponentType.MediaGallery,
   items: [{ media: { url: toMediaMarker(MessagePlaceholder.Gif) } }],
  },
 ]);

 assert.deepEqual(updates, [
  {
   where: { id: '123' },
   data: {
    components: [{ type: ComponentType.MediaGallery, items: [{ media: { url: '{{gif}}' } }] }],
   },
  },
 ]);
});
