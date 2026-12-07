export enum EconomyCommand {
 Shop = 'shop',
 Balance = 'balance',
 Leaderboard = 'leaderboard',
 Inventory = 'inventory',
 Pay = 'pay',
 Economy = 'economy',
}

export enum LeaderboardSubcommand {
 Economy = 'economy',
}

export enum EconomySubcommand {
 Give = 'give',
 Take = 'take',
 Set = 'set',
 Reset = 'reset',
 Leaderboard = 'leaderboard',
 Freeze = 'freeze',
}

export enum EconomyOption {
 User = 'user',
 Amount = 'amount',
 Reason = 'reason',
 Hide = 'hide',
 Item = 'item',
}
