export enum MessagePlaceholder {
 User = 'user',
 Username = 'username',
 Displayname = 'displayname',
 UserId = 'userid',
 UserAvatar = 'useravatar',
 UserCreated = 'usercreated',

 Server = 'server',
 ServerId = 'serverid',
 ServerIcon = 'servericon',
 Membercount = 'membercount',
 HumanCount = 'humancount',
 BotCount = 'botcount',
 BoostCount = 'boostcount',
 BoostTier = 'boosttier',

 Gif = 'gif',
 Days = 'days',
 Months = 'months',
 Streak = 'streak',
 Boosters = 'boosters',
 Milestone = 'milestone',

 Prize = 'prize',
 Time = 'time',
 Winners = 'winners',
 Entries = 'entries',
 Host = 'host',

 Confession = 'confession',
 Number = 'number',

 Action = 'action',
 Text = 'text',
 Source = 'source',
 Targets = 'targets',
 Count = 'count',

 Suggestion = 'suggestion',
 Upvotes = 'upvotes',
 Downvotes = 'downvotes',
 Status = 'status',
 Reason = 'reason',
 Tldr = 'tldr',
}

export const serverPlaceholders = [
 MessagePlaceholder.Server,
 MessagePlaceholder.ServerId,
 MessagePlaceholder.ServerIcon,
 MessagePlaceholder.Membercount,
 MessagePlaceholder.BoostCount,
 MessagePlaceholder.BoostTier,
];

export const countPlaceholders = [MessagePlaceholder.HumanCount, MessagePlaceholder.BotCount];

export const memberPlaceholders = [
 MessagePlaceholder.User,
 MessagePlaceholder.Username,
 MessagePlaceholder.Displayname,
 MessagePlaceholder.UserId,
 MessagePlaceholder.UserAvatar,
 MessagePlaceholder.UserCreated,
];

export const basePlaceholders = [...memberPlaceholders, ...serverPlaceholders];

export const withBasePlaceholders = (...extra: MessagePlaceholder[]): MessagePlaceholder[] => [
 ...basePlaceholders,
 ...extra,
];

export const withServerPlaceholders = (...extra: MessagePlaceholder[]): MessagePlaceholder[] => [
 ...serverPlaceholders,
 ...extra,
];

export const renderPlaceholderList = (placeholders: MessagePlaceholder[]): string =>
 placeholders.map((p) => `\`{{${p}}}\``).join(' ');

export const placeholderDoc = (...extra: MessagePlaceholder[]): string =>
 renderPlaceholderList(withBasePlaceholders(...extra));
