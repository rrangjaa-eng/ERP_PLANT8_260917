// 배열을 size씩 자른다 — 손익 읽기 · 잠금이 묶음 상한(PNL_READ_CHUNK)을 넘지 않게 호출자가 자를 때 쓴다(domain · repositories 공용).
export function chunked<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}
