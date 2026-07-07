/** Camelot wheel harmonic distance helpers. */

export function camelotDistance(a: string, b: string): number {
  if (a === b) return 0;

  const numA = parseInt(a.slice(0, -1), 10);
  const letterA = a.slice(-1);
  const numB = parseInt(b.slice(0, -1), 10);
  const letterB = b.slice(-1);

  if (numA === numB && letterA !== letterB) return 1;

  let diff = Math.abs(numA - numB);
  diff = Math.min(diff, 12 - diff);

  if (diff === 1 && letterA === letterB) return 1;
  if (diff === 2 && letterA === letterB) return 2;

  return 3 + diff * 0.5;
}

export function isCompatible(a: string, b: string): boolean {
  return camelotDistance(a, b) <= 1;
}
