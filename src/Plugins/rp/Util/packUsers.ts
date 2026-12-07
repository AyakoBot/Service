export const EVERYONE = 'everyone';

export const packUserId = (id: string) => BigInt(id).toString(36);

export const unpackUserId = (packed: string) =>
 [...packed.toLowerCase()]
  .reduce((acc, char) => acc * 36n + BigInt(parseInt(char, 36)), 0n)
  .toString();
