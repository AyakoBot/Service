import type { WelcomeSetting } from '@ayako/database';

import { designRefs, type SavedDesignRefs } from '../../../Util/savedRef.js';
import { GreetingKind } from '../Classes/Enums.js';
import { goodbyeDesignColumns, welcomeDesignColumns } from '../Plugin.js';

export interface GreetingConfig {
 active: boolean;
 channel: string | null;
 design: SavedDesignRefs;
 pingJoin: boolean;
 pingRoles: string[];
 pingUsers: string[];
}

export const getGreetingConfig = (row: WelcomeSetting, kind: GreetingKind): GreetingConfig =>
 (kind === GreetingKind.Welcome
  ? {
     active: row.welcomeActive,
     channel: row.welcomeChannel,
     design: designRefs(row, welcomeDesignColumns),
     pingJoin: row.welcomePingJoin,
     pingRoles: row.welcomePingRoles,
     pingUsers: row.welcomePingUsers,
    }
  : {
     active: row.goodbyeActive,
     channel: row.goodbyeChannel,
     design: designRefs(row, goodbyeDesignColumns),
     pingJoin: false,
     pingRoles: row.goodbyePingRoles,
     pingUsers: row.goodbyePingUsers,
    });
