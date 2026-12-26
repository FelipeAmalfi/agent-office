"use strict";
// AST-based check; no application code is executed or imported.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");

function crosses(file, specifier) {
  const value = specifier.replaceAll("\\", "/");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  if (/^(?:@|\/)?backend(?:\/|$)/.test(value)) return true;
  return value.startsWith(".") &&
    path.posix.normalize(path.posix.join(path.posix.dirname(file), value)).split("/")[0] === "backend";
}

// AO-206: inward modules of the Space session and budget. Each may import only the others, so API
// clients, DTOs, configuration, React and every package stay behind ports. The set is closed: all
// allowed targets are inspected too, which also rules out indirect dependencies.
const INWARD_MODULES = [
  "domain/budget",
  "domain/data-record",
  "domain/space",
  "features/budget/money",
  "features/session/rejected-sessions",
  "features/session/session",
  "features/session/session-port",
  "features/session/space-reader",
  "features/session/space-session",
].map(name => `frontend/src/${name}.ts`);

function pointsOutward(ts, file, node) {
  // A computed specifier cannot be checked, so it is refused.
  if (!node || !ts.isStringLiteralLike(node) || !node.text.startsWith(".")) return true;
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), node.text));
  return !INWARD_MODULES.includes(`${target}.ts`);
}

/** A renamed or removed module must fail the gate instead of silently leaving it. */
function missingInwardModules(names) {
  return INWARD_MODULES.filter(file => !names.includes(file));
}

// AO-207: designated liveness modules. The port imports nothing and the hook adds only React, so
// neither can hide an indirect dependency. Screens stay free, except for a direct import of an API client.
const HEALTH_PORT = "frontend/src/features/connectivity/health-reader.ts";
const CONNECTIVITY_CORE = new Map([
  [HEALTH_PORT, []],
  ["frontend/src/features/connectivity/useConnection.ts", ["react", HEALTH_PORT]],
]);
const CONNECTIVITY_SCREENS = [
  "frontend/src/components/ConnectionStatus.tsx",
  "frontend/src/features/connectivity/ConnectionMonitor.tsx",
];
const CONNECTIVITY_MODULES = [...CONNECTIVITY_CORE.keys(), ...CONNECTIVITY_SCREENS];

function bypassesHealthPort(ts, file, node) {
  // A computed specifier cannot be checked, so it is refused.
  if (!node || !ts.isStringLiteralLike(node)) return true;
  const isRelative = node.text.startsWith(".");
  const target = isRelative ? path.posix.normalize(path.posix.join(path.posix.dirname(file), node.text)) : node.text;
  const allowed = CONNECTIVITY_CORE.get(file);
  if (allowed) return !allowed.includes(target) && !allowed.includes(`${target}.ts`);
  // Rooted paths and URLs would reach a client without naming it relatively.
  return isRelative ? /^frontend\/src\/api(?:\/|$)/.test(target) : /^\/|:/.test(target);
}

function missingConnectivityModules(names) {
  return CONNECTIVITY_MODULES.filter(file => !names.includes(file));
}

// AO-020: a presentation-only dependency direction, not a runtime sandbox.
const UI_ROOT = "design-system/src/";
const UI_PACKAGE = "@agent-office/design-system";
const UI_PUBLIC = new Set([UI_PACKAGE, ...["styles.css", "brand/app.svg", "brand/light.svg", "brand/dark.svg", "brand/lockup.svg"].map(x => UI_PACKAGE + "/" + x)]);
const UI_NO_EFFECT_IDENTIFIERS = new Set(["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "localStorage", "sessionStorage", "indexedDB", "navigator", "document", "window", "globalThis", "eval", "Function", "process"]);
function isUiProduction(file) {
  return file.startsWith(UI_ROOT) &&
    !/(?:^|\/)(?:tests?|__tests__|fixtures)(?:\/|$)|\.(?:test|spec|typecheck)\.[^.]+$/.test(file);
}
function outsideUi(ts, file, node) {
  if (!node || !ts.isStringLiteralLike(node)) return true;
  const value = node.text;
  if (value === "react") return false;
  if (!/^\.\.?\/[A-Za-z0-9_.\/-]+$/.test(value)) return true;
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), value));
  if (!target.startsWith(UI_ROOT)) return true;
  const typed = /\.(?:ts|tsx|css)$/.test(target) ? target : target + ".ts";
  return !isUiProduction(typed) || /\.(?:test|spec|typecheck)(?:\.|$)/.test(target);
}
function inspectSource(ts, file, source) {
  const errors = [];
  const isInward = INWARD_MODULES.includes(file);
  const isConnectivity = CONNECTIVITY_MODULES.includes(file);
  const isUi = isUiProduction(file);
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) errors.push("TypeScript/JavaScript source syntax invalid");
  if (isUi && (ast.referencedFiles.length || ast.typeReferenceDirectives.length || ast.libReferenceDirectives.length)) errors.push("UI module uses reference directive");
  function inspectLiteral(node) {
    if (node && ts.isStringLiteralLike(node) && crosses(file, node.text)) {
      errors.push("frontend directly imports or references backend resource");
    }
  }
  function inspectModule(node) {
    inspectLiteral(node);
    if (file.startsWith("frontend/") && node && ts.isStringLiteralLike(node)) {
      const specifier = node.text.replaceAll("\\", "/");
      const relative = specifier.startsWith(".") && path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)).startsWith("design-system/");
      if (relative || (specifier.startsWith(UI_PACKAGE + "/") && !UI_PUBLIC.has(specifier))) errors.push("consumer bypasses public design-system exports");
    }
    if (isUi && outsideUi(ts, file, node)) errors.push("UI module imports outside presentation layer");
    if (isInward && pointsOutward(ts, file, node)) {
      errors.push(`inward module imports outside the core: ${path.posix.basename(file)}`);
    }
    if (isConnectivity && bypassesHealthPort(ts, file, node)) {
      errors.push(`connectivity module bypasses its reading port: ${path.posix.basename(file)}`);
    }
  }
  function visit(node) {
    if (isUi && ts.isIdentifier(node) && UI_NO_EFFECT_IDENTIFIERS.has(node.text)) errors.push("UI module references forbidden effect/configuration identifier");
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) {
      inspectModule(node.moduleSpecifier);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      inspectModule(node.moduleReference.expression);
      if (isUi) errors.push("UI module uses require import");
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      inspectModule(node.argument.literal);
    } else if (ts.isCallExpression(node)) {
      const e = node.expression;
      if (e.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(e) && e.text === "require") ||
          (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) &&
           e.expression.text === "require" && e.name.text === "resolve")) {
        inspectModule(node.arguments[0]);
        if (isUi) errors.push("UI module uses dynamic module loading");
      }
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "URL") {
      inspectLiteral(node.arguments?.[0]);
      if (isUi) errors.push("UI module uses asset URL construction");
    } else if ((isInward || isConnectivity || isUi) && ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      errors.push(`${isInward ? "inward" : isConnectivity ? "connectivity" : "UI"} module reads build configuration: ${path.posix.basename(file)}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return errors;
}

function inspectConfig(ts, file, content) {
  const result = ts.parseConfigFileTextToJson(file, content);
  if (result.error || !result.config) return ["tsconfig JSONC cannot be parsed"];
  const cfg = result.config;
  const options = cfg.compilerOptions || {};
  const errors = [];
  // Paths and references are relative to the config/baseUrl; protocol URLs are not imports.
  const targets = [];
  if (typeof options.baseUrl === "string") targets.push(options.baseUrl);
  for (const entries of Object.values(options.paths || {})) {
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (typeof entry === "string") {
          targets.push(entry);
          if (typeof options.baseUrl === "string") {
            targets.push("./" + path.posix.normalize(path.posix.join(options.baseUrl, entry)));
          }
        }
      }
    }
  }
  if (Array.isArray(cfg.references)) for (const ref of cfg.references) targets.push(ref.path);
  if (typeof cfg.extends === "string") targets.push(cfg.extends);
  else if (Array.isArray(cfg.extends)) targets.push(...cfg.extends);
  for (const target of targets) if (typeof target === "string" && crosses(file, target)) {
    errors.push("frontend tsconfig references backend source/resources");
  }
  return errors;
}

function safePath(file) {
  return "path-digest:" + crypto.createHash("sha256").update(file).digest("hex").slice(0,20);
}

function run(ts, root) {
  const names = execFileSync("git", ["ls-files", "-z"], { cwd: root }).toString("utf8").split("\0");
  const relevant = names.filter(file => (file.startsWith("frontend/") || file.startsWith("design-system/")) &&
    (/\.(?:[cm]?js|jsx|ts|tsx|[cm]ts)$/.test(file) || /(?:^|\/)tsconfig(?:\.[^.]+)?\.json$/.test(file)));
  let count = 0;
  for (const file of relevant) {
    const full = path.resolve(root, file);
    if (!full.startsWith(root + path.sep) || fs.lstatSync(full).isSymbolicLink() ||
      !fs.realpathSync(full).startsWith(root + path.sep) || fs.statSync(full).size > 8 * 1024 * 1024) {
      console.error("FAIL", safePath(file), "unsafe or oversize source");
      count++;
      continue;
    }
    const text = fs.readFileSync(full, "utf8");
    const errors = file.endsWith(".json") ? inspectConfig(ts, file, text) : inspectSource(ts, file, text);
    for (const error of errors) {
      console.error("FAIL", safePath(file), error);
      count++;
    }
  }
  if (relevant.length) for (const file of missingInwardModules(relevant)) {
    console.error("FAIL", `inward module missing: ${path.posix.basename(file)}`);
    count++;
  }
  if (relevant.length) for (const file of missingConnectivityModules(relevant)) {
    console.error("FAIL", `connectivity module missing: ${path.posix.basename(file)}`);
    count++;
  }
  if (!relevant.length) console.log("Frontend AST: NOT APPLICABLE (no tracked JS/TS source or tsconfig)");
  else console.log("Frontend/design-system AST inspected", relevant.length, "tracked files");
  return count ? 1 : 0;
}

module.exports = { crosses, inspectSource, inspectConfig, missingInwardModules, missingConnectivityModules, run };
if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error("pinned TypeScript compiler path required");
    process.exitCode = run(require(path.resolve(process.argv[2])), fs.realpathSync(process.cwd()));
  } catch {
    console.error("FAIL: frontend AST could not safely inspect checkout");
    process.exitCode = 1;
  }
}
