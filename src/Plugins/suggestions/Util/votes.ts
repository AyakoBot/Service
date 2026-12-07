export const toggleVote = (
 upvoted: string[],
 downvoted: string[],
 userId: string,
 up: boolean,
): { upvoted: string[]; downvoted: string[] } => ({
 upvoted:
  up && !upvoted.includes(userId)
   ? [...upvoted, userId]
   : upvoted.filter((u) => u !== userId),
 downvoted:
  !up && !downvoted.includes(userId)
   ? [...downvoted, userId]
   : downvoted.filter((u) => u !== userId),
});
