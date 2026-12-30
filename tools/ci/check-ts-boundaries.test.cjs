"use strict";
const assert = require("node:assert/strict");
const { inspectSource, inspectConfig, missingInwardModules, missingConnectivityModules, inspectMigratedCss: inspectCss, readPublicTokens, inspectHtml } = require("./check-ts-boundaries.cjs");
const ts = require(require("node:path").resolve(process.argv[2]));
const tokenIndex = readPublicTokens(ts, require("node:path").resolve(__dirname,"../.."));
const inspectMigratedCss = source=>inspectCss(source,tokenIndex);
const file = "frontend/src/app.tsx";
assert.equal(inspectSource(ts, file, 'import { useState } from "react"; import "./feature";').length, 0);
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
assert.equal(inspectConfig(ts, "frontend/tsconfig.json", '{"compilerOptions":{"strict":true}}').length, 0);
assert.ok(inspectConfig(ts, "frontend/tsconfig.json", '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}').length);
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
]) assert.ok(inspectSource(ts, core, source).length, "expected session core failure: " + source);
for (const outside of ["features/session/SessionPage.tsx", "app/ConnectedApp.tsx", "features/session/space-session.test.tsx"]) {
  const toApi = outside.startsWith("app/") ? "../api/space" : "../../api/space";
  assert.deepEqual(inspectSource(ts, "frontend/src/" + outside, 'import { useState } from "react"; import { readSpace } from "' + toApi + '";'), []);
}
assert.equal(missingInwardModules([core]).length, 15);
assert.ok(missingInwardModules([core]).includes("frontend/src/domain/data-record.ts"));
const whiteboardCore = "frontend/src/domain/whiteboard/document.ts";
assert.ok(missingInwardModules([core]).includes(whiteboardCore));
assert.ok(!missingInwardModules([core, whiteboardCore]).includes(whiteboardCore));
assert.deepEqual(inspectSource(ts, whiteboardCore, 'export const compareContent = (a, b) => a === b;'), []);
for (const source of [
  'import { readSpace } from "../../api/space";',
  'import { atlas } from "../../demo/planning/planning-example";',
  'import { useState } from "react";',
  'export type { PlanningFixture } from "../../demo/planning/planning-example";',
]) assert.ok(inspectSource(ts, whiteboardCore, source).some(error => error.includes("inward module imports outside the core")), "expected Whiteboard core boundary failure: " + source);
// Chains: every module the core may import is inspected too, so the link that leaves is always caught.
const chain = {
  "features/session/space-session.ts": 'import type { SessionState } from "./session";',
  "features/session/session.ts": 'import type { BudgetPreference } from "../../domain/budget";',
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
  view: "frontend/src/features/connectivity/ConnectionStatus.tsx",
  facade: "frontend/src/features/connectivity/port.ts",
};
for (const [name, source] of [
  ["port", 'export interface HealthReader { readonly read: (signal: AbortSignal) => Promise<unknown> }'],
  ["hook", 'import { useEffect, useState } from "react"; import type { HealthReader } from "./health-reader";'],
  ["monitor", 'import { ConnectionStatus } from "./ConnectionStatus"; import { useConnection } from "./useConnection";'],
  ["view", 'import { useId } from "react"; import { Icon } from "@agent-office/design-system"; import type { Connection } from "./useConnection";'],
  ["view", '// import { fetchHealth } from "../../api/health";\nconst label = "../../api/health";'],
]) assert.deepEqual(inspectSource(ts, connectivity[name], source), [], "expected allowed connectivity import: " + name + ": " + source);
for (const [name, source] of [
  ["view", 'import { fetchHealth, HealthError } from "../../api/health";'],
  ["view", 'import type { HealthErrorKind } from "../../api/health";'],
  ["view", 'export { fetchHealth } from "../../api/health";'],
  ["view", 'export * from "../../api/health";'],
  ["view", 'type Kind = import("../../api/health").HealthErrorKind;'],
  ["view", 'const api = import("../../api/health");'],
  ["view", 'const target = "../../api/health"; const api = import(target);'],
  ["view", 'const api = require("../../api/health");'],
  ["view", 'import api = require("../../api/health");'],
  ["view", 'import { createHttpHealthReader } from "../../api/http-health-reader";'],
  ["view", 'import { fetchHealth } from "../../features/../api/health";'],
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
]) assert.ok(inspectSource(ts, connectivity[name], source).length, "expected connectivity failure: " + name + ": " + source);
for (const outside of ["app/App.tsx", "components/EmptyState.tsx", "api/http-health-reader.ts", "features/connectivity/connection.test.tsx"]) {
  assert.deepEqual(inspectSource(ts, "frontend/src/" + outside, 'import { useState } from "react"; import { fetchHealth } from "../api/health";'), []);
}
assert.deepEqual(missingConnectivityModules(Object.values(connectivity)), []);
assert.deepEqual(missingConnectivityModules([connectivity.port, connectivity.facade, connectivity.hook, connectivity.monitor]), [connectivity.view]);
console.log("TypeScript AST fixtures: 84 assertions passed (synthetic)");

// AO-020: standalone UI is a presentation-only dependency layer.
const ui = "design-system/src/Button.tsx";
for (const source of [
  'import { useId } from "react"; import { Badge } from "./Badge"; import "./ui.css";',
  'export type { Tone } from "./types";',
  'import { Icon } from "./nested/Icon";',
]) assert.deepEqual(inspectSource(ts, ui, source), []);
for (const source of [
  'import type { Space } from "../domain/space";',
  'import { App } from "../app/App";',
  'import { readSpace } from "../api/space";',
  'import { SessionNotice } from "../features/session/SessionNotice";',
  'import { Link } from "react-router-dom";',
  'import { createRoot } from "react-dom/client";',
  'import { fixture } from "../demo/fixtures";',
  'import { fixture } from "./Button.test";',
  'import { fixture } from "./contracts.typecheck";',
  'import { fixture } from "./nested/../../test/setup";',
  'import "node:fs";', 'import "/src/ui/Badge";',
  'import "./../ui/../api/health";', 'import "./nested/../Badge?raw";',
  String.raw`import "./nested\\Icon";`, 'export * from "../app/App";',
  'type X = import("../domain/space").Space;',
  'const x = import("./Badge");', 'const x = import(target);',
  'const x = require("./Badge");', 'const x = require.resolve("./Badge");',
  'import x = require("./Badge");', 'const x = import.meta.env;',
  'const x = new URL("./icon.svg", import.meta.url);',
  '/// <reference path="../domain/space.ts" />',
]) assert.ok(inspectSource(ts, ui, source).length, "expected UI boundary failure: " + source);
assert.deepEqual(inspectSource(ts, "design-system/src/Button.test.tsx", 'import { render } from "@testing-library/react";'), []);
assert.deepEqual(inspectSource(ts, "design-system/src/contracts.typecheck.tsx", 'import { Button } from "./Button";'), []);
console.log("AO-020: 30 UI boundary assertions passed (synthetic)");

// Public package API is the only allowed consumer import path.
for (const specifier of ["@agent-office/design-system", "@agent-office/design-system/styles.css", "@agent-office/design-system/brand/lockup.svg"]) assert.deepEqual(inspectSource(ts, "frontend/e2e/harness/gallery.tsx", 'import "' + specifier + '";'), []);
for (const specifier of ["@agent-office/design-system/src/Button", "../../../design-system/src/Button", "@agent-office/design-system/brand/unknown.svg"]) assert.ok(inspectSource(ts, "frontend/e2e/harness/gallery.tsx", 'import "' + specifier + '";').length);
for (const source of ['fetch("https://example.test");', 'localStorage.getItem("x");', 'const x = process.env;', 'new WebSocket("wss://example.test")']) assert.ok(inspectSource(ts, ui, source).length);
console.log("AO-020: 10 consumer/effect assertions passed (synthetic)");

// AO-026 staged visual boundary (feature internals not yet migrated are intentionally unaffected).
for (const [file, source] of [
  ['frontend/src/app/App.tsx', 'import { Icon } from "../components/Icon";'],
  ['frontend/src/features/home/Home.tsx', 'import { EmptyState } from "../../components/EmptyState";'],
  ['frontend/src/app/App.tsx', 'import { Home } from "../features/home/Home";'],
  ['frontend/src/features/home/Home.tsx', 'export const X = () => <button>Action</button>;'],
  ['frontend/src/features/home/Home.tsx', 'export const X = () => <div style={{color:"#fff"}}/>;'],
]) assert.ok(inspectSource(ts, file, source).length, 'expected AO026 visual/facade failure: '+source);
assert.deepEqual(inspectMigratedCss(".x { color:var(--ao-ui-primary); padding:clamp(var(--ao-ui-space-2),3vw,var(--ao-ui-space-4)); }"), []);
for (const css of [".x { color:#ffffff; }", ".x { padding:12px; }", ".x { font-size:15px; }", ".x { border:1px solid #fff; }"]) assert.ok(inspectMigratedCss(css).length);
assert.deepEqual(inspectSource(ts,"frontend/src/app/App.tsx",'import { Home } from "../features/home"; import { BrandMark } from "@agent-office/design-system";'),[]);
assert.ok(inspectSource(ts,"frontend/src/features/chat/LocalScratch.tsx",'export const X = () => <textarea/>;').length);
console.log("AO026 stage A visual/facade assertions passed (synthetic)");
// AO050: Projects joins the closed facade list with one named view; nothing else becomes public.
const projectsIndex = "frontend/src/features/projects/index.ts";
for (const [file, source] of [
  ["frontend/src/demo/projects/ProjectsPreview.tsx", 'import { ProjectsView } from "../../features/projects";'],
  ["frontend/src/app/App.tsx", 'import { ProjectsView } from "../features/projects";'],
  [projectsIndex, 'export { ProjectsView } from "./ProjectsView";'],
]) assert.deepEqual(inspectSource(ts, file, source), [], "expected Projects facade acceptance: " + source);
for (const [file, source] of [
  ["frontend/src/demo/projects/ProjectsPreview.tsx", 'import { ProjectsView } from "../../features/projects/ProjectsView";'],
  ["frontend/src/demo/projects/ProjectsPreview.tsx", 'import type { ProjectsState } from "../../features/projects/model";'],
  ["frontend/src/app/App.tsx", 'import { ProjectDetail } from "../features/projects";'],
  ["frontend/src/app/App.tsx", 'import * as projects from "../features/projects";'],
  [projectsIndex, 'export * from "./ProjectsView";'],
  [projectsIndex, 'export { ProjectsView } from "./ProjectsView"; export type { ProjectsState } from "./model";'],
  ["frontend/src/features/projects/ProjectsView.tsx", 'import { projectExamples } from "../../demo/projects/projects-example";'],
]) assert.ok(inspectSource(ts, file, source).length, "expected Projects boundary failure: " + source);
console.log("AO050 Projects facade assertions passed (synthetic)");
for (const source of ['export * from "./Home";','export { Secret } from "./Home";','export { Home } from "./Home"; export { Hidden } from "./hidden";','import { Home } from "./Home"; export { Home };']) {
  assert.ok(inspectSource(ts,"frontend/src/features/home/index.ts",source).length,"expected closed feature facade rejection "+source);
}
assert.deepEqual(inspectSource(ts,"frontend/src/features/home/index.ts",'export { Home } from "./Home";'),[]);

for (const [file, source] of [
 ["frontend/src/features/budget/BudgetPage.tsx", 'import { SessionNotice } from "../session/SessionNotice";'],
 ["frontend/src/features/session/model.ts", 'export * from "./session";'],
 ["frontend/src/features/session/port.ts", 'export { parseOutcome } from "./space-reader";'],
 ["frontend/src/features/session/application.ts", 'export { rejectionOf } from "./rejected-sessions";'],
 ["frontend/src/app/ConnectedApp.tsx", 'import { createSpaceSession } from "../features/session/space-session";'],
]) assert.ok(inspectSource(ts,file,source).length,"expected Stage B public boundary rejection "+source);
for (const source of [
  'import { createSpaceSession } from "/src/features/session/space-session";',
  'import { createSpaceSession } from "/src/features/session/space-session.ts?raw";',
  'const target = "../features/session/space-session"; const x = import(target);',
  'const x = import.meta.glob("../features/session/*");',
  'const name = "space-session"; const x = import(\`../session/\${name}.ts\`);',
  'const x = require("../features/session/" + suffix);',
]) assert.ok(inspectSource(ts,"frontend/src/app/ConnectedApp.tsx",source).length,"expected Stage B rooted/computed rejection "+source);
assert.deepEqual(inspectSource(ts,"frontend/src/app/ConnectedApp.tsx",'import { createSpaceSession } from "/src/features/session/application";'),[]);

// AO028: every new frontend source is subject to the final boundary.
for (const [file, source] of [
  ["frontend/src/features/future/Novel.tsx", 'export const X = () => <button/>;'],
  ["frontend/src/features/future/Novel.tsx", 'export const X = (props) => <section {...props}/>;'],
  ["frontend/src/features/feed/FeedPage.tsx", 'import { resolveRuns } from "../mission-control/runs";'],
  ["frontend/src/features/feed/FeedPage.tsx", 'import { RunsState } from "/src/features/mission-control/runs.ts?raw";'],
  ["frontend/src/features/chat/LocalScratch.tsx", 'import { FeedPage } from "../feed/FeedPage";'],
  ["frontend/src/demo/DemoApp.tsx", 'import { Button } from "@agent-office/design-system/src/Button";'],
]) assert.ok(inspectSource(ts,file,source).length,"expected AO028 final source rejection "+source);
for (const css of ['.x { border-radius: 13px; }', '.x { --local:#fff; color:var(--local); }', '.x { fill:#fff; }', '.x { filter:blur(2px); }', '.x { background-image:linear-gradient(#fff,#eee); }', '@import url(https://example.invalid/legacy.css);']) {
  assert.ok(inspectMigratedCss(css).length,'expected AO028 final CSS rejection '+css);
}
for (const source of [
  'import * as model from "../mission-control/model";',
  'import { Hidden } from "../mission-control/model";',
  'import { RunsState } from "../mission-control/model";',
  'const name = "../mission-control/runs"; const p = import(name);',
  'const p = import.meta.glob("../mission-control/*");',
  'import { resolveRuns } from "/@fs/private/frontend/src/features/mission-control/runs.ts";',
  'import { resolveRuns } from "@/features/mission-control/runs";',
  'export const X = () => <div className="panel"/>;',
  'const X = React.createElement("button");',
]) assert.ok(inspectSource(ts,"frontend/src/features/feed/FeedPage.tsx",source).length);
assert.deepEqual(inspectSource(ts,"frontend/src/features/feed/FeedPage.tsx",
  'import { resolveRuns, type RunsState } from "/src/features/mission-control/model";'),[]);
assert.ok(inspectSource(ts,"frontend/src/features/mission-control/model.ts",'export * from "./runs";').length);
assert.ok(inspectSource(ts,"frontend/src/features/mission-control/runs.ts",'import { Button } from "@agent-office/design-system";').length);
assert.ok(inspectSource(ts,"frontend/src/features/session/session.ts",'import type { BudgetPreference } from "../budget/money";').length);
assert.ok(inspectSource(ts,"frontend/src/features/connectivity/ConnectionStatus.tsx",'import { FeedPage } from "../feed/FeedPage";').length);
assert.deepEqual(inspectMigratedCss("html:has(.demo-banner) { scroll-padding-top:160px; } .x { grid-template-columns:repeat(auto-fit,minmax(90px,1fr)); align-items:flex-end; text-align:right; }"),[]);
console.log("AO028 final source/CSS/facade assertions passed (synthetic)");

assert.ok(inspectSource(ts,"frontend/src/features/mission-control/runs.ts",'import { MAX_BUDGET_MINOR } from "../../domain/budget";').length);

// Independent Guardian regression: custom-property digits must not escape the visual rule.
for (const css of [
  '.x { --ao-ui-space-2: 400px; padding:var(--ao-ui-space-2); }',
  '.x { --local1: #fff; }',
  '.x { --local_var: 2; }',
  '.x { --ao-ui-2: ; }',
]) assert.ok(inspectMigratedCss(css).length,'Guardian RED custom variable '+css);
assert.ok(inspectSource(ts,"frontend/src/features/feed/FeedPage.tsx",'import { resolveRuns } from "officeAlias";').length);
assert.ok(inspectConfig(ts,"frontend/tsconfig.json",'{"compilerOptions":{"paths":{"officeAlias":["./src/features/mission-control/runs"]}}}').length);
assert.ok(inspectSource(ts,"frontend/vite.config.ts",'export default {resolve:{alias:{officeAlias:"/src/features/mission-control/runs"}}}').length);
assert.ok(inspectSource(ts,"frontend/src/features/feed/FeedPage.tsx",'const load=import.meta["glob"]("../mission-control/*");').length);
assert.ok(inspectSource(ts,"frontend/src/features/feed/FeedPage.tsx",'const load=require["resolve"]("../mission-control/runs");').length);
assert.ok(inspectSource(ts,"frontend/src/features/feed/FeedPage.tsx",'import { createElement as ce } from "react";').length);
assert.ok(inspectSource(ts,"frontend/src/features/feed/FeedPage.tsx",'import { demoReadyA } from "../../demo/run-fixtures";').length);
assert.ok(inspectSource(ts,"frontend/src/features/mission-control/runs.ts",'fetch("https://example.invalid");').length);
console.log("AO028 Guardian rework assertions passed (synthetic)");

// Remaining independent Judge/QA fixtures, actual candidate bypasses recorded before this fix.
const view="frontend/src/features/feed/FeedPage.tsx";
for (const source of [
  'import {createElement as h} from "react";export const X=()=>h("button",{style:{color:"red"}});',
  'import {jsx as h} from "react/jsx-runtime";export const X=()=>h("button",{});',
  'import React from "react";export const X=()=>React["createElement"]("button",{});',
  'import * as R from "react";export const X=()=>R.createElement("button",{});',
  'export const X=()=> <details><summary>Details</summary></details>;',
  'export const X=()=> <><progress/><meter/></>;',
  'export const X=()=> <section className={"panel"}/>;',
  'export const X=()=> <div className={"pa"+"nel"}/>;',
  'export const X=()=> <div className={unchecked}/>;',
  'const asset=new URL("../../../../design-system/src/brand/app.svg",import.meta.url);',
  'const asset=new URL("../mission-control/runs.ts",import.meta.url);',
]) assert.ok(inspectSource(ts,view,source).length,"expected QA/Judge closure "+source);
assert.ok(inspectMigratedCss('.x { color:var(--ao-ui-color-typo); }').length);
assert.deepEqual(inspectMigratedCss('.x { color:var(--ao-ui-on-warning-container); padding:var(--ao-ui-space-2); }'),[]);
assert.ok(inspectSource(ts,"frontend/src/app/App.tsx",'import { demoReadyA } from "../demo/run-fixtures";').length);
assert.deepEqual(inspectSource(ts,"frontend/src/demo/DemoApp.tsx",'const url=new URL(window.location.href); import { App } from "../app/App";'),[]);
for(const source of ['fetch("https://example.invalid");','localStorage.getItem("x");','document.title="foo";']) assert.ok(inspectSource(ts,"frontend/src/features/mission-control/runs.ts",source).length);
assert.deepEqual(inspectSource(ts,"frontend/src/main.tsx",'const base=import.meta.env.VITE_API_BASE_URL;'),[]);
const actualHtml=require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../../frontend/index.html"),"utf8");
assert.deepEqual(inspectHtml("frontend/index.html",actualHtml),[]);
for(const injection of ['<button>raw</button>','<details><summary>raw</summary></details>','<script>window.x=1</script>','<div style="color:red">x</div>']) {
  assert.ok(inspectHtml("frontend/index.html",actualHtml.replace('<div id="root"></div>','<div id="root"></div>'+injection)).length);
}
assert.ok(inspectHtml("frontend/index.html",actualHtml.replace('/src/main.tsx','/src/demo/main.tsx')).length);
assert.ok(inspectHtml("frontend/public/rogue.html",actualHtml).length);
console.log("AO028 independent review rework source, CSS and HTML assertions passed");

const actualVite=require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../../frontend/vite.config.ts"),"utf8");
assert.deepEqual(inspectSource(ts,"frontend/vite.config.ts",actualVite),[]);
assert.ok(inspectSource(ts,"frontend/vite.config.ts",actualVite.replace("plugins: [react()]","plugins: [react(), aliasPlugin()]")).length);
assert.ok(inspectSource(ts,"frontend/vite.config.ts",actualVite.replace("plugins: [react()]",'plugins: [react()], ["resolve"]:{alias:{react:"./secret"}}')).length);
assert.ok(inspectSource(ts,"frontend/src/app/App.tsx",'import { f } from "../__tests__/fixture";').length);
console.log("AO028 reviewed Vite entry and test-source boundary assertions passed");

assert.ok(inspectSource(ts,"frontend/src/app/App.tsx",'import { x } from "../../public/visual.js";').length);
assert.ok(inspectConfig(ts,"frontend/tsconfig.json",'{"extends":"./external.json"}').length);

// Guardian cycle 2: a source excluded from production AST must never be imported by production.
for (const specifier of [
  "./__tests__/RawView","./tests/RawView.tsx","/src/features/feed/__tests__/RawView.tsx",
  "./fixtures/RawView","./harness/RawView","./__mocks__/RawView","./RawView.fixture","./RawView.harness.tsx",
  "./__tests__","/src/features/feed/tests/RawView.tsx?raw",
]) assert.ok(inspectSource(ts,view,'import {X} from "'+specifier+'";').length,"Guardian blocked excluded source "+specifier);

for(const file of ["frontend/src/features/connectivity/ConnectionStatus.tsx","frontend/src/features/connectivity/ConnectionMonitor.tsx"]) {
  assert.ok(inspectSource(ts,file,'import {createElement as h} from "react"; export const X=()=>h("button",{});').length);
}
for(const file of ["frontend/src/features/connectivity/ConnectionStatus.tsx","frontend/src/features/connectivity/ConnectionMonitor.tsx","frontend/src/features/session/space-session.ts","frontend/src/features/mission-control/runs.ts"]) {
  for(const source of ['const load=require; load("../../api/space")','require["resolve"]("../../api/space")']) assert.ok(inspectSource(ts,file,source).length);
}
assert.ok(inspectSource(ts,view,'import x from "/src/../demo.html?raw";').length);
for(const source of ['Math.random();','Math["random"]();']) assert.ok(inspectSource(ts,"frontend/src/features/mission-control/runs.ts",source).length);
for(const css of [".item:focus-visible {outline:none;}",".item:focus-visible {outline:0;}",".item:focus-visible {outline-color:transparent;}",".item:focus-visible {outline-width:0;}"]) assert.ok(inspectMigratedCss(css).length);
assert.deepEqual(inspectMigratedCss(".item:focus-visible {outline-color:var(--ao-ui-rail-focus);}"),[]);
assert.deepEqual(inspectSource(ts,"frontend/src/demo/DemoApp.tsx",'import {demoSessions} from "./fixtures"; import {demoRunsFor} from "./run-fixtures";'),[]);
console.log("AO028 second independent review source, purity and focus fixtures passed");

// Guardian cycle 3: extensionless Vite imports must have exactly the file's source role.
for (const stem of ["Raw-fixtures","feed-harness","demo-mock","Raw.fixture","Raw.test","Raw.spec","Raw.typecheck"]) {
  for (const extension of ["",".ts",".tsx",".js",".jsx",".mts",".mjs"]) {
    assert.ok(inspectSource(ts,view,'import {X} from "./'+stem+extension+'";').length,"same producer role "+stem+extension);
    assert.ok(inspectSource(ts,view,'import {X} from "/src/features/feed/'+stem+extension+'";').length,"same rooted producer role "+stem+extension);
    if(extension) assert.deepEqual(inspectSource(ts,"frontend/src/features/feed/"+stem+extension,'export const X=()=> React.createElement("button",{});'),[]);
  }
}

assert.deepEqual(inspectSource(ts,"frontend/src/features/feed/Future.tsx",'import { X } from "./FutureView";'),[]);
assert.deepEqual(inspectSource(ts,"frontend/src/features/feed/Future.tsx",'import { X } from "/src/features/feed/FutureView.tsx";'),[]);
for (const name of ["fixtures","fixtures.ts","run-fixtures","run-fixtures.ts"]) {
  assert.deepEqual(inspectSource(ts,"frontend/src/demo/DemoApp.tsx",'import { X } from "./'+name+'";'),[]);
  assert.ok(inspectSource(ts,"frontend/src/app/App.tsx",'import { X } from "../demo/'+name+'";').length);
}
console.log("AO028 same source role with explicit/extensionless Vite imports passed");
