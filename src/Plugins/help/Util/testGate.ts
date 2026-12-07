export const gate = (expected: number) => {
 const waiting: (() => void)[] = [];

 return <T>(value: T): Promise<T> =>
  new Promise((resolve) => {
   waiting.push(() => resolve(value));
   if (waiting.length === expected) waiting.forEach((release) => release());
  });
};
