"use strict";
const assert = require("node:assert/strict");
const { inspectSource, inspectConfig } = require("./check-ts-boundaries.cjs");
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
console.log("TypeScript AST fixtures: 15 assertions passed (synthetic)");
