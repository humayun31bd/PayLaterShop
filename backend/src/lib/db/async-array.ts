/**
 * Sequential async versions of array helpers. Used where code ported from the
 * synchronous better-sqlite3 driver now awaits queries inside callbacks: they run
 * one item at a time, preserving the original ordering and transaction semantics.
 */
export async function mapSeq<T, R>(arr: Iterable<T>, fn: (v: T, i: number) => R | Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  for (const v of arr) out.push(await fn(v, i++));
  return out;
}
export async function forEachSeq<T>(arr: Iterable<T>, fn: (v: T, i: number) => unknown): Promise<void> {
  let i = 0;
  for (const v of arr) await fn(v, i++);
}
export async function filterSeq<T>(arr: Iterable<T>, fn: (v: T, i: number) => unknown): Promise<T[]> {
  const out: T[] = [];
  let i = 0;
  for (const v of arr) if (await fn(v, i++)) out.push(v);
  return out;
}
export async function reduceSeq<T, A>(arr: Iterable<T>, fn: (acc: A, v: T, i: number) => A | Promise<A>, init: A): Promise<A> {
  let acc = init;
  let i = 0;
  for (const v of arr) acc = await fn(acc, v, i++);
  return acc;
}
export async function someSeq<T>(arr: Iterable<T>, fn: (v: T, i: number) => unknown): Promise<boolean> {
  let i = 0;
  for (const v of arr) if (await fn(v, i++)) return true;
  return false;
}
export async function everySeq<T>(arr: Iterable<T>, fn: (v: T, i: number) => unknown): Promise<boolean> {
  let i = 0;
  for (const v of arr) if (!(await fn(v, i++))) return false;
  return true;
}
export async function findSeq<T>(arr: Iterable<T>, fn: (v: T, i: number) => unknown): Promise<T | undefined> {
  let i = 0;
  for (const v of arr) if (await fn(v, i++)) return v;
  return undefined;
}
export async function flatMapSeq<T, R>(arr: Iterable<T>, fn: (v: T, i: number) => R | R[] | Promise<R | R[]>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  for (const v of arr) {
    const r = await fn(v, i++);
    if (Array.isArray(r)) out.push(...r); else out.push(r);
  }
  return out;
}
