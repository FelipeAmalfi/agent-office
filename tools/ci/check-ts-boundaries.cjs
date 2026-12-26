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
  "domain/budget-format",
  "domain/data-record",
  "domain/space",
  "features/budget/money",
  "features/session/rejected-sessions",
  "features/session/session",
  "features/session/model",
  "features/session/port",
  "features/session/application",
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
  ["frontend/src/features/connectivity/port.ts", [HEALTH_PORT]],
  ["frontend/src/features/connectivity/useConnection.ts", ["react", HEALTH_PORT]],
]);
const CONNECTIVITY_SCREENS = [
  "frontend/src/features/connectivity/ConnectionStatus.tsx",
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
// AO026/AO027 stages A and B; remaining C screens retain explicitly temporary legacy presentation.
const MIGRATED_VISUAL = new Set([
  "frontend/src/app/App.tsx",
  "frontend/src/features/home/Home.tsx",
  "frontend/src/features/connectivity/ConnectionStatus.tsx",
  "frontend/src/features/connectivity/ConnectionMonitor.tsx",
  ...["session/SessionNotice","session/SessionPage","budget/BudgetPage","budget/BudgetPreferences","chat/ChatPage","chat/LocalScratch","chat/SpaceContextPanel"].map(name => "frontend/src/features/"+name+".tsx"),
]);
const FEATURE_FACADES = new Map([
  ["home","Home"],["connectivity","ConnectionMonitor"],["budget","BudgetPage"],
  ["chat","ChatPage"],["feed","FeedPage"],["mission-control","MissionControlPage"],["session","SessionPage"],
].map(([feature,entry]) => ["frontend/src/features/"+feature+"/index.ts",entry]));
const HEALTH_FACADE = "frontend/src/features/connectivity/port.ts";
const SESSION_ROOT = "frontend/src/features/session/";
const SESSION_PUBLIC = new Map([
  ["index", [["./SessionPage", false, ["SessionPage"]], ["./SessionNotice", false, ["SessionNotice"]]]],
  ["model", [["./session", true, ["SessionState","SpaceView","BlockedSessionKind"]], ["./session", false, ["SESSION_UNAVAILABLE"]]]],
  ["port", [["./session-port", true, ["SessionPort","SpaceContext"]], ["./space-reader", true, ["SpaceReader","SpaceReadRequest","SpaceReadOutcome"]]]],
  ["application", [["./space-session", false, ["createSpaceSession"]], ["./space-session", true, ["SpaceSession"]]]],
].map(([name, exports]) => [SESSION_ROOT+name+".ts", exports]));
function closedFacade(ts, ast, file) {
  const name = FEATURE_FACADES.get(file);
  const expected = SESSION_PUBLIC.get(file) ?? (name ? [["./"+name,false,[name]]] :
    file === HEALTH_FACADE ? [["./health-reader",true,["HealthReader","HealthOutcome"]]] : null);
  if (!expected) return true;
  if (ast.statements.length !== expected.length) return false;
  const matched = new Set();
  for (const declaration of ast.statements) {
    if (!ts.isExportDeclaration(declaration) || !declaration.moduleSpecifier ||
        !ts.isStringLiteral(declaration.moduleSpecifier) || !declaration.exportClause ||
        !ts.isNamedExports(declaration.exportClause)) return false;
    const elements = declaration.exportClause.elements;
    const source = declaration.moduleSpecifier.text;
    const i = expected.findIndex(([target,typeOnly,names]) => source === target &&
      declaration.isTypeOnly === typeOnly && elements.length === names.length &&
      elements.every(element => !element.propertyName && !element.isTypeOnly && names.includes(element.name.text)) &&
      new Set(elements.map(element=>element.name.text)).size === names.length);
    if (i < 0 || matched.has(i)) return false;
    matched.add(i);
  }
  return true;
}
const MIGRATED_CSS = new Set([
  "frontend/src/app/shell.css", "frontend/src/features/home/home.css",
  "frontend/src/features/connectivity/connection.css",
  ...["session/session","budget/budget","chat/chat"].map(name => "frontend/src/features/"+name+".css"),
]);
function inspectMigratedCss(source) {
  const errors = [];
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of text.matchAll(/(?:^|[;{])\s*([a-z-]+)\s*:\s*([^;}]+)/gi)) {
    const [, property, value] = match;
    if (!/^(?:color|background(?:-color)?|border(?:-[a-z-]+)?|font(?:-[a-z-]+)?|line-height|letter-spacing|outline(?:-[a-z-]+)?|box-shadow|(?:margin|padding)(?:-[a-z-]+)?|gap)$/.test(property)) continue;
    // Structural zero/auto, border styles and viewport scale in a clamp are not visual tokens.
    const remaining = value.replace(/var\(--ao-ui-[a-z0-9-]+\)/g, " ")
      .replace(/\b(?:auto|none|solid|transparent|inherit|currentColor|clamp)\b|\b0\b|\b\d+(?:\.\d+)?vw\b|[\s(),]/gi, "");
    if (remaining) errors.push("migrated visual CSS must consume design-system tokens: " + property);
  }
  return errors;
}
function inspectSource(ts, file, source) {
  const errors = [];
  const isInward = INWARD_MODULES.includes(file);
  const isConnectivity = CONNECTIVITY_MODULES.includes(file);
  const isUi = isUiProduction(file);
  const migrated = MIGRATED_VISUAL.has(file);
  const externalSessionConsumer = file.startsWith("frontend/src/") && !file.startsWith(SESSION_ROOT) &&
    !file.startsWith("frontend/src/test/") && !/\.(?:test|spec)\.[^.]+$/.test(file);
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) errors.push("TypeScript/JavaScript source syntax invalid");
  if (!closedFacade(ts, ast, file)) errors.push("feature facade must expose only its named public entry");
  if (isUi && (ast.referencedFiles.length || ast.typeReferenceDirectives.length || ast.libReferenceDirectives.length)) errors.push("UI module uses reference directive");
  function inspectLiteral(node) {
    if (node && ts.isStringLiteralLike(node) && crosses(file, node.text)) {
      errors.push("frontend directly imports or references backend resource");
    }
  }
  function inspectModule(node) {
    inspectLiteral(node);
    if (externalSessionConsumer && node && ts.isStringLiteralLike(node)) {
      // The Vite app root is frontend/. Resolve its /src paths and relative imports;
      // strip Vite query/hash suffixes before checking the explicit facade.
      const spec = node.text.replaceAll("\\", "/").split(/[?#]/, 1)[0];
      const target = spec.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), spec))
        : spec.startsWith("/src/") ? path.posix.normalize("frontend" + spec) : spec;
      if (target.startsWith(SESSION_ROOT) &&
          !SESSION_PUBLIC.has(target.endsWith(".ts") ? target : target+".ts")) errors.push("consumer bypasses public session facade");
    }
    if (migrated && node && ts.isStringLiteralLike(node)) {
      const value = node.text.replaceAll("\\", "/");
      const target = value.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), value)) : value;
      if (/frontend\/src\/components\/(?:Icon|EmptyState)(?:\.[a-z]+)?$/.test(target)) errors.push("migrated view imports legacy visual primitive");
      if (file === "frontend/src/app/App.tsx" && /^frontend\/src\/features\/[^/]+\/.+/.test(target)
          && !/frontend\/src\/features\/(?:mission-control\/runs|session\/model)(?:\.ts)?$/.test(target)) errors.push("App must import feature screen facade");
    }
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
    if (migrated && (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))) {
      if (ts.isIdentifier(node.tagName) && ["button", "input", "select", "textarea", "svg"].includes(node.tagName.text)) errors.push("migrated view uses legacy native visual control");
      if (node.attributes.properties.some(prop => ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name) && prop.name.text === "style")) errors.push("migrated view uses inline visual style");
    }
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
        if (externalSessionConsumer && !isInward && !isConnectivity &&
            (!node.arguments[0] || !ts.isStringLiteralLike(node.arguments[0]))) errors.push("consumer uses unresolved module loading");
        if (isUi) errors.push("UI module uses dynamic module loading");
      } else if (externalSessionConsumer && ts.isPropertyAccessExpression(e) &&
        ts.isMetaProperty(e.expression) && e.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
        ["glob", "globEager"].includes(e.name.text)) {
        errors.push("consumer uses Vite glob module loading");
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
  const relevant = names.filter(file => MIGRATED_CSS.has(file) || (file.startsWith("frontend/") || file.startsWith("design-system/")) &&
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
    const errors = MIGRATED_CSS.has(file) ? inspectMigratedCss(text) : file.endsWith(".json") ? inspectConfig(ts, file, text) : inspectSource(ts, file, text);
    for (const error of errors) {
      console.error("FAIL", safePath(file), error);
      count++;
    }
  }
  if (relevant.length) for (const file of missingInwardModules(relevant)) {
    console.error("FAIL", `inward module missing: ${path.posix.basename(file)}`);
    count++;
  }
  if (relevant.length) for (const file of [...MIGRATED_VISUAL, ...MIGRATED_CSS, ...FEATURE_FACADES.keys(), ...SESSION_PUBLIC.keys()]) if (!relevant.includes(file)) {
    console.error("FAIL", safePath(file), "registered migrated view or facade missing");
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

module.exports = { crosses, inspectSource, inspectConfig, inspectMigratedCss, missingInwardModules, missingConnectivityModules, run };
if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error("pinned TypeScript compiler path required");
    process.exitCode = run(require(path.resolve(process.argv[2])), fs.realpathSync(process.cwd()));
  } catch {
    console.error("FAIL: frontend AST could not safely inspect checkout");
    process.exitCode = 1;
  }
}
