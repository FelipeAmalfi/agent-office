"use strict";
const assert = require("node:assert/strict");
const { inspectSource, inspectConfig, missingInwardModules } = require("./check-ts-boundaries.cjs");
const ts = require(require("node:path").resolve(process.argv[2]));
const file = "frontend/src/app.tsx";
assert.equal(inspectSource(ts, file, 'import React from "react"; import "./feature";').length, 0);
assert.equal(inspectSource(ts, file, '// import x from "../../backend/app";\nconst label = "backend/api";').length, 0);
assert.equal(inspectSource(ts, file, 'const p = new URL("https://example.com/backend/api");').length, 0);
for (const source of [
  'import type { X } from "../../backend/app";',
  'export { X } from "../../backend/app";',
  'import "../../backend/app";',
  'const x = import("../../backend/app");',
  'const x = require("../../backend/app");',
  'const x = require.resolve("../../backend/app");',
  'const x = new URL("../../backend/private", import.meta.url);',
  'type X = import("../../backend/app").X;',
  'import x from "@backend/app";',
]) assert.ok(inspectSource(ts, file, source).length, "expected cross-boundary failure");
assert.equal(inspectConfig(ts, "frontend/tsconfig.json", '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}').length, 0);
assert.ok(inspectConfig(ts, "frontend/tsconfig.json", '{"references":[{"path":"../backend"}]}').length);
assert.ok(inspectConfig(ts, "frontend/tsconfig.json", '{"compilerOptions":{"paths":{"@bad/*":["../backend/*"]}}}').length);
// AO-206: the session and budget core reaches the outside only through its own ports.
const core = "frontend/src/features/session/space-session.ts";
for (const source of [
  'import { rejectionOf } from "./rejected-sessions"; import type { SpaceReader } from "./space-reader";',
  'import type { BudgetPreference } from "../../domain/budget";',
  'export type { SessionState } from "./session"; export const PENDING = 1;',
  '// import { readSpace } from "../../api/space";\nconst label = "../../api/space";',
]) assert.deepEqual(inspectSource(ts, core, source), []);
for (const source of [
  'import { readSpace } from "../../api/space";',
  'import type { SpaceResult } from "../../api/space";',
  'export { readSpace } from "../../api/space";',
  'export * from "../../api/space";',
  'type Dto = import("../../api/space").SpaceResponse;',
  'const api = import("../../api/space");',
  'const target = "../../api/space"; const api = import(target);',
  'const api = require("../../api/space");',
  'import api = require("../../api/space");',
  'import { createHttpSpaceReader } from "../../api/http-space-reader";',
  'import { useState } from "react";',
  'import { Link } from "react-router-dom";',
  'import { SessionNotice } from "./SessionNotice";',
  'import { ConnectedApp } from "../../app/ConnectedApp";',
  'import { readSpace } from "/src/api/space";',
  'const base = import.meta.env.VITE_API_BASE_URL;',
]) assert.equal(inspectSource(ts, core, source).length, 1, "expected session core failure: " + source);
for (const outside of ["features/session/SessionPage.tsx", "app/ConnectedApp.tsx", "features/session/space-session.test.tsx"]) {
  assert.deepEqual(inspectSource(ts, "frontend/src/" + outside, 'import React from "react"; import { readSpace } from "../../api/space";'), []);
}
assert.equal(missingInwardModules([core]).length, 6);
// Chains: every module the core may import is inspected too, so the link that leaves is always caught.
const chain = {
  "features/session/space-session.ts": 'import type { SessionState } from "./session";',
  "features/session/session.ts": 'import type { BudgetPreference } from "../budget/money";',
  "features/budget/money.ts": 'export type { BudgetPreference } from "../../domain/budget";',
  "domain/budget.ts": 'export interface BudgetPreference { readonly limitMinor: number }',
  "features/budget/BudgetPreferences.tsx": 'import { useState } from "react"; import { currencies } from "./money";',
  "components/EmptyState.tsx": 'import { Link } from "react-router-dom";',
  "api/space.ts": 'import { currencies } from "../domain/budget";',
};
const inspectChain = changes => Object.entries({ ...chain, ...changes })
  .flatMap(([name, source]) => inspectSource(ts, "frontend/src/" + name, source));
assert.deepEqual(inspectChain({}), []);
for (const [name, source] of [
  ["features/budget/money.ts", 'import { MAX_LIMIT_MINOR } from "../../api/space";'],
  ["features/budget/money.ts", 'export type { SpaceResponse } from "../../api/space";'],
  ["features/budget/money.ts", 'import { useState } from "react";'],
  ["features/budget/money.ts", 'import { currencyLabels } from "./BudgetPreferences";'],
  ["features/budget/money.ts", 'import { helper } from "./helper";'],
  ["features/session/session.ts", 'import { icon } from "../../components/Icon";'],
  ["domain/budget.ts", 'import type { SpaceResponse } from "../api/space";'],
  ["domain/budget.ts", 'import type { ReactNode } from "react";'],
  ["domain/budget.ts", 'export const base = import.meta.env.VITE_API_BASE_URL;'],
]) assert.deepEqual(inspectChain({ [name]: source }).length, 1, "expected transitive failure: " + name + ": " + source);
console.log("TypeScript AST fixtures: 49 assertions passed (synthetic)");
