/**
 * 시험 데이터 이름의 무작위 접미어는 6자 이상이어야 한다.
 *
 * 같은 DB에 여러 스펙이 사람 · 라벨을 쌓는다 — 4자(16^4 = 65,536가지)는 우연히 겹치고 6자는 16^6 ≈ 1,677만 가지다.
 * 변수 이름이 아니라 값의 출처(randomUUID)를 따라가 판정한다.
 */

const MIN_LENGTH = 6;
const CUT_METHODS = new Set(["slice", "substring", "substr"]);
// 문자열을 문자열로 돌려주는 메서드 — 이것을 거쳐도 무작위 값이다. split처럼 배열을 내는 것은 넣지 않는다.
const STRING_METHODS = new Set([
  ...CUT_METHODS,
  "replace",
  "replaceAll",
  "toUpperCase",
  "toLowerCase",
  "toString",
  "trim",
]);

function methodName(callee) {
  return callee.type === "MemberExpression" && !callee.computed ? callee.property.name : null;
}

function numberValue(node) {
  if (node?.type === "Literal" && typeof node.value === "number") return node.value;
  if (node?.type === "UnaryExpression" && node.operator === "-") {
    const value = numberValue(node.argument);
    return value === null ? null : -value;
  }
  return null;
}

// 남기는 글자 수. 리터럴로 알 수 없으면 null.
function keptLength(method, [start, end]) {
  const from = numberValue(start);
  if (from === 0) return numberValue(end);
  // substring은 음수를 0으로 봐서 전체를 남긴다.
  if (from !== null && from < 0 && !end && method !== "substring") return -from;
  return null;
}

const minRandomSuffix = {
  meta: {
    type: "problem",
    docs: { description: "Random suffixes cut from randomUUID() must keep at least 6 characters." },
    schema: [],
    messages: {
      shortRandomSuffix:
        "무작위 접미어는 6자 이상(기본 8자, 길이 상한 칸은 6자) — 같은 DB에 쌓인 시험 데이터 이름이 우연히 겹친다",
    },
  },
  create(context) {
    function constInit(identifier) {
      let scope = context.sourceCode.getScope(identifier);
      while (scope && !scope.set.has(identifier.name)) scope = scope.upper;
      const def = scope?.set.get(identifier.name)?.defs[0];
      if (def?.type !== "Variable" || def.parent?.kind !== "const" || def.node.id.type !== "Identifier") return null;
      return def.node.init;
    }

    function isRandom(node, seen = new Set()) {
      if (!node || seen.has(node)) return false;
      seen.add(node);
      if (node.type === "Identifier") return isRandom(constInit(node), seen);
      if (node.type !== "CallExpression") return false;
      const { callee } = node;
      if (callee.type === "Identifier") {
        if (callee.name === "randomUUID") return true;
        return callee.name === "String" && isRandom(node.arguments[0], seen);
      }
      const method = methodName(callee);
      if (method === "randomUUID") return true;
      return STRING_METHODS.has(method) && isRandom(callee.object, seen);
    }

    return {
      CallExpression(node) {
        const method = methodName(node.callee);
        if (!CUT_METHODS.has(method)) return;
        const length = keptLength(method, node.arguments);
        if (length === null || length >= MIN_LENGTH) return;
        if (isRandom(node.callee.object)) context.report({ node, messageId: "shortRandomSuffix" });
      },
    };
  },
};

export default minRandomSuffix;
