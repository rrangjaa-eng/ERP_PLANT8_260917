// 속성 시험용 시드 고정 난수 — 실패한 사례를 같은 시드로 다시 낼 수 있어야 해서 전역 난수 함수를 쓰지 않는다.
// mulberry32: 32비트 상태 하나짜리 생성기. 같은 시드면 같은 수열이다.
export type Rng = {
  /** [0, 1) 실수 */
  next(): number;
  /** [min, max] 정수(양끝 포함, 안전 정수 범위) */
  int(min: number, max: number): number;
  /** [min, max] BigInt(양끝 포함, 크기 한도 없음) */
  bigint(min: bigint, max: bigint): bigint;
  /** 배열에서 하나 */
  pick<T>(items: readonly T[]): T;
  /** ratio 확률로 경계값 목록에서, 아니면 [min, max] 범위에서 고른 정수 */
  intWithEdges(min: number, max: number, edges: readonly number[], ratio?: number): number;
};

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const bigint = (min: bigint, max: bigint): bigint => {
    if (max < min) throw new RangeError("max < min");
    const span = max - min + BigInt(1);
    // 32비트 조각을 넉넉히 이어 붙여 span보다 큰 수를 만든 뒤 나머지를 쓴다 — 치우침은 시험 목적에 무시할 만하다.
    let acc = BigInt(0);
    let bound = BigInt(1);
    while (bound < span * BigInt(1024)) {
      acc = acc * BigInt(4294967296) + BigInt(Math.floor(next() * 4294967296));
      bound *= BigInt(4294967296);
    }
    return min + (acc % span);
  };
  const int = (min: number, max: number): number => Number(bigint(BigInt(min), BigInt(max)));
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(next() * items.length)];
    if (item === undefined) throw new RangeError("빈 배열");
    return item;
  };
  const intWithEdges = (min: number, max: number, edges: readonly number[], ratio = 0.2): number => {
    const inRange = edges.filter((edge) => edge >= min && edge <= max);
    if (inRange.length > 0 && next() < ratio) return pick(inRange);
    return int(min, max);
  };
  return { next, int, bigint, pick, intWithEdges };
}

// 금액 경계값 — 0, ±1, 반 단위 근처, 범위 끝, 1원 · 10원 단위 배수 ± 1.
export const MONEY_EDGES: readonly number[] = [
  0, 1, -1, 5, -5, 9, 10, 11, -9, -10, -11, 50_000, 50_001, 49_999,
  999_999_999_999, 999_999_999_995, 999_999_999_990, -1_000_000_000_000, -999_999_999_999, -999_999_999_995,
  94_000_000_000, 999_999_995_001,
];
