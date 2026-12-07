export const origin = 'Boosters';

export const sweepKey = 'boosters:sweep';
export const sweepIntervalSeconds = 86400;

// ponytail: SendMessageCache already provides the old `send`'s coalescing — a 10 s window that
// flushes early at 10 queued payloads. The old 6000-char early flush is unreachable underneath that
// cap for these embeds (~500 chars each, so 10 of them ≈ 5000); revisit only if the copy grows.
export const logMergeTimeoutMs = 10000;

export const leaderboardLimit = 29;
export const maxTierRoles = 25;
