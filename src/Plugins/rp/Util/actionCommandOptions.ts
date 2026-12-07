import {
 SlashCommandStringOption,
 SlashCommandUserOption,
 type SlashCommandOptionsOnlyBuilder,
 type SlashCommandSubcommandBuilder,
} from '@discordjs/builders';

import type { RPCommand } from '../Constants/interactions.js';

export const addActionOptions = <
 T extends SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandBuilder,
>(
 builder: T,
 entry: RPCommand,
): T => {
 if (entry.users) {
  builder.addUserOption(
   new SlashCommandUserOption()
    .setName('user')
    .setDescription('The User to interact with')
    .setRequired(entry.reqUser),
  );
 }

 builder.addStringOption(
  new SlashCommandStringOption()
   .setName('text')
   .setDescription('The text to Display')
   .setRequired(false),
 );

 entry.specialOptions?.forEach((option) =>
  builder.addStringOption(
   new SlashCommandStringOption()
    .setName(option.name)
    .setDescription(option.desc)
    .setRequired(false),
  ),
 );

 if (entry.users) {
  Array.from({ length: 5 }).forEach((_value, index) =>
   builder.addUserOption(
    new SlashCommandUserOption()
     .setName(`user-${index}`)
     .setDescription('Another User to interact with')
     .setRequired(false),
   ),
  );
 }

 return builder;
};
