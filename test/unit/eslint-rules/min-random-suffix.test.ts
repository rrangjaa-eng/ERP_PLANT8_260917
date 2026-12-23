import { RuleTester } from "@typescript-eslint/rule-tester";
import { afterAll, describe, it } from "vitest";
import rule from "../../../eslint/rules/min-random-suffix.mjs";

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester();

// require-action-client.test.ts와 같은 이유의 캐스팅.
type RuleModuleParam = Parameters<typeof ruleTester.run>[1];

const invalid = [
  "const a = randomUUID().slice(0, 3);",
  "const a = `기안${randomUUID().slice(0, 4)}`;",
  "const a = crypto.randomUUID().slice(0, 5);",
  "const a = randomUUID().substring(0, 4);",
  "const a = randomUUID().substr(0, 4);",
  "const a = randomUUID().slice(-4);",
  "const a = randomUUID().substr(-4);",
  "const id = randomUUID(); const a = id.slice(0, 4);",
  "const id = randomUUID(); const short = id.replace(/-/g, ''); const a = short.slice(0, 4);",
  "const suffix = randomUUID().slice(0, 8); const a = suffix.slice(0, 4);",
  "const a = randomUUID().replace(/-/g, '').slice(0, 4);",
  "const a = randomUUID().replaceAll('-', '').toUpperCase().slice(0, 4);",
  "const a = String(randomUUID()).slice(0, 4);",
  "const id = randomUUID(); function f() { return id.slice(0, 4); }",
];

const valid = [
  "const a = randomUUID().slice(0, 6);",
  "const a = randomUUID().slice(0, 8);",
  "const a = randomUUID().slice(-6);",
  "const a = randomUUID().slice(9);",
  "const today = seoulToday(); const a = today.slice(0, 4);",
  "const suffix = '2099-01-01'; const a = suffix.slice(0, 4);",
  "function f(x) { return x.slice(0, 4); }",
  "const id = randomUUID(); function f(id) { return id.slice(0, 4); }",
  "let id = randomUUID(); id = 'abcdef'; const a = id.slice(0, 4);",
  "const parts = randomUUID().split('-').slice(0, 2);",
  "const a = a.slice(0, 4);",
];

ruleTester.run("min-random-suffix", rule as unknown as RuleModuleParam, {
  valid: valid.map((code) => ({ name: code, code })),
  invalid: invalid.map((code) => ({ name: code, code, errors: [{ messageId: "shortRandomSuffix" }] })),
});
