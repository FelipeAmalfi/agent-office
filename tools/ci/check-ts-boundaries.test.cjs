"use strict";
const assert = require("node:assert/strict");
const { inspectSource, inspectConfig, missingInwardModules, missingConnectivityModules } = require("./check-ts-boundaries.cjs");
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
assert.equal(missingInwardModules([core]).length, 8);
assert.ok(missingInwardModules([core]).includes("frontend/src/domain/data-record.ts"));
// Chains: every module the core may import is inspected too, so the link that leaves is always caught.
const chain = {
  "features/session/space-session.ts": 'import type { SessionState } from "./session";',
  "features/session/session.ts": 'import type { BudgetPreference } from "../budget/money";',
  "features/budget/money.ts": 'export type { BudgetPreference } from "../../domain/budget";',
  "domain/budget.ts": 'import { ownData } from "./data-record"; export interface BudgetPreference { readonly limitMinor: number }',
  "domain/data-record.ts": 'export const ownData = Object.getOwnPropertyDescriptor;',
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
  ["domain/data-record.ts", 'import { readSpace } from "../api/space";'],
  ["domain/data-record.ts", 'import { useEffect } from "react";'],
  ["domain/budget.ts", 'import type { ReactNode } from "react";'],
  ["domain/budget.ts", 'export const base = import.meta.env.VITE_API_BASE_URL;'],
]) assert.deepEqual(inspectChain({ [name]: source }).length, 1, "expected transitive failure: " + name + ": " + source);
// AO-207: liveness reaches HTTP only through its reading port, which App composes with the adapter.
const connectivity = {
  port: "frontend/src/features/connectivity/health-reader.ts",
  hook: "frontend/src/features/connectivity/useConnection.ts",
  monitor: "frontend/src/features/connectivity/ConnectionMonitor.tsx",
  view: "frontend/src/components/ConnectionStatus.tsx",
};
for (const [name, source] of [
  ["port", 'export interface HealthReader { readonly read: (signal: AbortSignal) => Promise<unknown> }'],
  ["hook", 'import { useEffect, useState } from "react"; import type { HealthReader } from "./health-reader";'],
  ["monitor", 'import { ConnectionStatus } from "../../components/ConnectionStatus"; import { useConnection } from "./useConnection";'],
  ["view", 'import { useId } from "react"; import { Icon } from "./Icon"; import type { Connection } from "../features/connectivity/useConnection";'],
  ["view", '// import { fetchHealth } from "../api/health";\nconst label = "../api/health";'],
]) assert.deepEqual(inspectSource(ts, connectivity[name], source), [], "expected allowed connectivity import: " + name + ": " + source);
for (const [name, source] of [
  ["view", 'import { fetchHealth, HealthError } from "../api/health";'],
  ["view", 'import type { HealthErrorKind } from "../api/health";'],
  ["view", 'export { fetchHealth } from "../api/health";'],
  ["view", 'export * from "../api/health";'],
  ["view", 'type Kind = import("../api/health").HealthErrorKind;'],
  ["view", 'const api = import("../api/health");'],
  ["view", 'const target = "../api/health"; const api = import(target);'],
  ["view", 'const api = require("../api/health");'],
  ["view", 'import api = require("../api/health");'],
  ["view", 'import { createHttpHealthReader } from "../api/http-health-reader";'],
  ["view", 'import { fetchHealth } from "./../features/../api/health";'],
  ["view", 'import { fetchHealth } from "/src/api/health";'],
  ["view", 'import { fetchHealth } from "https://example.test/health.js";'],
  ["view", 'const base = import.meta.env.VITE_API_BASE_URL;'],
  ["monitor", 'import { createHttpHealthReader } from "../../api/http-health-reader";'],
  ["hook", 'import { fetchHealth } from "../../api/health";'],
  ["hook", 'import { createHttpHealthReader } from "../../api/http-health-reader";'],
  ["hook", 'import { helper } from "./helper";'],
  ["hook", 'import { Link } from "react-router-dom";'],
  ["port", 'import type { HealthErrorKind } from "../../api/health";'],
  ["port", 'import type { ReactNode } from "react";'],
]) assert.equal(inspectSource(ts, connectivity[name], source).length, 1, "expected connectivity failure: " + name + ": " + source);
for (const outside of ["app/App.tsx", "components/EmptyState.tsx", "api/http-health-reader.ts", "features/connectivity/connection.test.tsx"]) {
  assert.deepEqual(inspectSource(ts, "frontend/src/" + outside, 'import React from "react"; import { fetchHealth } from "../api/health";'), []);
}
assert.deepEqual(missingConnectivityModules(Object.values(connectivity)), []);
assert.deepEqual(missingConnectivityModules([connectivity.port, connectivity.hook, connectivity.monitor]), [connectivity.view]);
console.log("TypeScript AST fixtures: 84 assertions passed (synthetic)");
