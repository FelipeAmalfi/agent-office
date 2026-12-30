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
  "domain/whiteboard/document",
  "features/budget/money",
  "features/mission-control/runs",
  "features/mission-control/model",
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
  if (file === "frontend/src/features/mission-control/runs.ts") return true;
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
// AO028: every production source is guarded, not only the registered known screens.
const MIGRATED_VISUAL = new Set([
  "frontend/src/app/App.tsx",
  "frontend/src/features/home/Home.tsx",
  "frontend/src/demo/DemoApp.tsx",
  "frontend/src/features/mission-control/MissionControlPage.tsx",
  "frontend/src/features/mission-control/RunsPanel.tsx",
  "frontend/src/features/feed/FeedPage.tsx",
  "frontend/src/features/connectivity/ConnectionStatus.tsx",
  "frontend/src/features/connectivity/ConnectionMonitor.tsx",
  ...["session/SessionNotice","session/SessionPage","budget/BudgetPage","budget/BudgetPreferences","chat/ChatPage","chat/LocalScratch","chat/SpaceContextPanel"].map(name => "frontend/src/features/"+name+".tsx"),
]);
const FEATURE_FACADES = new Map([
  ["home","Home"],["connectivity","ConnectionMonitor"],["budget","BudgetPage"],
  ["chat","ChatPage"],["feed","FeedPage"],["mission-control","MissionControlPage"],["session","SessionPage"],
  ["projects","ProjectsView"],
].map(([feature,entry]) => ["frontend/src/features/"+feature+"/index.ts",entry]));
const HEALTH_FACADE = "frontend/src/features/connectivity/port.ts";
const SESSION_ROOT = "frontend/src/features/session/";
const SESSION_PUBLIC = new Map([
  ["index", [["./SessionPage", false, ["SessionPage"]], ["./SessionNotice", false, ["SessionNotice"]]]],
  ["model", [["./session", true, ["SessionState","SpaceView","BlockedSessionKind"]], ["./session", false, ["SESSION_UNAVAILABLE"]]]],
  ["port", [["./session-port", true, ["SessionPort","SpaceContext"]], ["./space-reader", true, ["SpaceReader","SpaceReadRequest","SpaceReadOutcome"]]]],
  ["application", [["./space-session", false, ["createSpaceSession"]], ["./space-session", true, ["SpaceSession"]]]],
].map(([name, exports]) => [SESSION_ROOT+name+".ts", exports]));
const RUNS_FACADE = "frontend/src/features/mission-control/model.ts";
function facadeSpec(file) {
  const name = FEATURE_FACADES.get(file);
  return SESSION_PUBLIC.get(file) ?? (name ? [["./"+name,false,[name]]] :
    file === HEALTH_FACADE ? [["./health-reader",true,["HealthReader","HealthOutcome"]]] :
    file === RUNS_FACADE ? [["./runs",false,["RUNS_UNAVAILABLE","RUN_STATUSES","RUN_TASKS","isTerminal","resolveRuns"]],
      ["./runs",true,["RunsState","RunStatus","RunTask","RunView"]]] : null);
}
function closedFacade(ts, ast, file) {
  const expected = facadeSpec(file);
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
  "frontend/src/document.css", "frontend/src/demo/demo.css",
  "frontend/src/features/mission-control/mission-control.css", "frontend/src/features/feed/feed.css",
  "frontend/src/features/connectivity/connection.css",
  ...["session/session","budget/budget","chat/chat"].map(name => "frontend/src/features/"+name+".css"),
]);
// Only known structural properties may have raw geometry. The app cannot introduce a
// private variable, imported stylesheet or new visual property. Not a general CSS parser.
const STRUCTURAL_CSS = new Set([
  "align-items","display","flex","flex-direction","flex-shrink","flex-wrap","grid-template-columns",
  "height","justify-content","left","max-width","min-height","min-width","overflow","overflow-wrap",
  "place-items","position","scroll-padding-top","text-align","top","transform","width","z-index",
]);
const VISUAL_CSS = /^(?:color|background(?:-color)?|border(?:-[a-z-]+)?|font(?:-[a-z-]+)?|line-height|letter-spacing|outline(?:-[a-z-]+)?|box-shadow|(?:margin|padding)(?:-[a-z-]+)?|gap|text-decoration)$/;
function stripTokens(value) { return value.replace(/var\(--ao-ui-[a-z0-9-]+\)/g, " "); }
function readPublicTokens(ts, root) {
  const read = relative => {
    const file = path.resolve(root, relative);
    if (!file.startsWith(path.resolve(root) + path.sep) || fs.lstatSync(file).isSymbolicLink() ||
        !fs.realpathSync(file).startsWith(path.resolve(root) + path.sep) || fs.statSync(file).size > 8 * 1024 * 1024) {
      throw new Error("unsafe token source");
    }
    return fs.readFileSync(file, "utf8");
  };
  const css = read("design-system/src/ui.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const tokens = new Set([...css.matchAll(/[;{]\s*(--ao-ui-[a-z0-9-]+)\s*:/g)].map(match=>match[1]));
  const ast = ts.createSourceFile("theme.ts", read("design-system/src/theme.ts"), ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) throw new Error("invalid theme token source");
  const declarations = ast.statements.filter(ts.isVariableStatement).flatMap(statement=>[...statement.declarationList.declarations]);
  const role = declarations.find(declaration=>ts.isIdentifier(declaration.name) && declaration.name.text === "COLOR_ROLES");
  const initializer = role?.initializer;
  if (!initializer || !ts.isCallExpression(initializer) || !ts.isPropertyAccessExpression(initializer.expression) ||
      !ts.isIdentifier(initializer.expression.expression) || initializer.expression.expression.text !== "Object" ||
      initializer.expression.name.text !== "freeze" || initializer.arguments.length !== 1) throw new Error("invalid public role declaration");
  const input = initializer.arguments[0];
  const array = ts.isAsExpression(input) ? input.expression : input;
  if (!ts.isArrayLiteralExpression(array) || !array.elements.length || !tokens.size) throw new Error("empty token index");
  for (const element of array.elements) {
    if (!ts.isStringLiteral(element) || !/^[a-z][A-Za-z]*$/.test(element.text)) throw new Error("invalid public color role");
    tokens.add("--ao-ui-" + element.text.replace(/[A-Z]/g, letter=>"-" + letter.toLowerCase()));
  }
  return tokens;
}
function inspectMigratedCss(source, knownTokens) {
  const errors = [];
  if (!(knownTokens instanceof Set) || !knownTokens.size) return ["consumer CSS requires the actual DS public token index"];
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/@(?!media\s*\()/i.test(text) || /\\|url\s*\(|expression\s*\(/i.test(text)) errors.push("consumer CSS forbids imports, escapes and external values");
  if (/[;{]\s*--[^:;{}]+:/.test(text)) errors.push("consumer CSS cannot define or override a custom property");
  for (const match of text.matchAll(/var\(\s*(--[a-z0-9_-]+)\s*[,)]/gi)) {
    if (!knownTokens.has(match[1])) errors.push("consumer CSS references undeclared design-system token");
  }
  for (const match of text.matchAll(/[;{]\s*([a-z-]+)\s*:\s*([^;{}]+)/gi)) {
    const [, property, value] = match;
    if (STRUCTURAL_CSS.has(property)) {
      const remaining = stripTokens(value)
        .replace(/-?\d+(?:\.\d+)?(?:px|%|vh|vw|ch|fr)?|\b(?:auto-fit|fit-content|max-content|min-content|flex-start|flex-end|space-between|auto|none|flex|grid|row|column|wrap|nowrap|fixed|sticky|start|end|center|stretch|left|right|anywhere|repeat|minmax|min|max|translateY|hidden)\b|[\s(),]/gi, "");
      if (!remaining) continue;
      errors.push("consumer structural CSS has unsupported value: " + property);
    } else if (VISUAL_CSS.test(property)) {
      if (/^outline(?:-color|-width|-style)?$/.test(property) && /(?:^|\s)(?:none|transparent|0)(?:\s|$)/i.test(value.trim())) {
        errors.push("consumer CSS cannot suppress a focus outline");
        continue;
      }
      const interpolated = /^clamp\(var\(--ao-ui-[a-z0-9-]+\),\s*\d+(?:\.\d+)?vw,\s*var\(--ao-ui-[a-z0-9-]+\)\)$/.test(value.trim());
      const remaining = stripTokens(value)
        .replace(/\b(?:auto|none|solid|transparent|inherit|currentColor|underline)\b|\b0\b|[\s(),]/gi, "");
      if (interpolated) continue;
      if (remaining) errors.push("migrated visual CSS must consume design-system tokens: " + property);
    } else errors.push("consumer CSS property is not an approved composition property: " + property);
  }
  return errors;
}

// One role function governs both parsing and every normalized import target (including
// extensionless files/directories). Test/demo modules cannot become hidden production views.
function appSourceRole(file) {
  // Vite resolves extensionless source imports. Strip one supported source suffix
  // symmetrically from producer file paths and normalized consumer targets.
  const stem = file.replace(/\.[cm]?[jt]sx?$/i, "");
  if (stem === "frontend/src/demo") return "demo";
  if (!stem.startsWith("frontend/src/")) return "outside";
  if (/^frontend\/src\/demo\/(?:fixtures|run-fixtures)$/.test(stem)) return "demo";
  const segments = stem.slice("frontend/src/".length).split("/");
  if (segments.some(segment =>
      /^(?:tests?|__tests__|fixtures?|__fixtures__|harness|__mocks__|mocks?)$/i.test(segment) ||
      /(?:^|[-.])(?:tests?|spec|typecheck|fixtures?|harness|mocks?)$/i.test(segment))) return "test";
  return stem.startsWith("frontend/src/demo/") ? "demo" : "application";
}
function isAppProduction(file) {
  return ["application","demo"].includes(appSourceRole(file));
}
function featureName(file) {
  return /^frontend\/src\/features\/([^/]+)(?:\/|$)/.exec(file)?.[1];
}
function resolveConsumerPath(file, specifier) {
  const spec = specifier.replaceAll("\\", "/").split(/[?#]/, 1)[0];
  if (spec.startsWith(".")) return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
  if (spec.startsWith("/src/")) return path.posix.normalize("frontend" + spec);
  return spec;
}
function allowsFacadeImport(ts, target, declaration) {
  const feature = featureName(target);
  if (!feature) return false;
  const root = "frontend/src/features/" + feature;
  const facade = target === root || target === root + "/" ? root + "/index.ts"
    : target.endsWith(".ts") ? target : target + ".ts";
  const expected = facadeSpec(facade);
  if (!expected || !declaration || !ts.isImportDeclaration(declaration)) return false;
  const clause = declaration.importClause;
  if (!clause || clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false;
  const permitted = new Map(expected.flatMap(([,typeOnly,names]) => names.map(name => [name,typeOnly])));
  return clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every(item => {
    const name = (item.propertyName ?? item.name).text;
    return permitted.has(name) && permitted.get(name) === (clause.isTypeOnly || item.isTypeOnly);
  });
}
const STRUCTURAL_TAGS = new Set(["a","aside","div","section","header","main","nav","h1","h2","h3","li","option","p","span","strong"]);
const CONSUMER_PACKAGES = new Set(["react","react-dom/client","react-router-dom", ...UI_PUBLIC]);
const LEGACY_CLASS = /(?:^|\s)(?:panel|panel__header|badge|eyebrow|card-link|empty-state|button|run-row)(?:--[^\s]+)?(?:\s|$)/;
const RUNS_PURE = new Set(["frontend/src/features/mission-control/runs.ts", RUNS_FACADE]);
const RUN_EFFECTS = new Set([...UI_NO_EFFECT_IDENTIFIERS,"console","Date","performance","crypto","setTimeout","setInterval","queueMicrotask"]);
function possibleClassNames(ts, node) {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return possibleClassNames(ts, node.expression);
  if (ts.isConditionalExpression(node)) {
    const yes=possibleClassNames(ts,node.whenTrue), no=possibleClassNames(ts,node.whenFalse);
    return yes && no ? [...yes,...no] : null;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left=possibleClassNames(ts,node.left), right=possibleClassNames(ts,node.right);
    return left && right && left.length * right.length <= 32 ? left.flatMap(a=>right.map(b=>a+b)) : null;
  }
  if (ts.isTemplateExpression(node)) {
    let result=[node.head.text];
    for (const segment of node.templateSpans) {
      const choices=possibleClassNames(ts,segment.expression);
      if (!choices || result.length*choices.length > 32) return null;
      result=result.flatMap(a=>choices.map(b=>a+b+segment.literal.text));
    }
    return result;
  }
  return null;
}
function inspectClass(ts, file, prop) {
  if (!prop.initializer) return false;
  if (ts.isStringLiteral(prop.initializer)) return !LEGACY_CLASS.test(prop.initializer.text);
  if (!ts.isJsxExpression(prop.initializer) || !prop.initializer.expression) return false;
  const expression=prop.initializer.expression;
  // Only this existing status-derived structural modifier is dynamic; no arbitrary class builders.
  if (file === "frontend/src/features/connectivity/ConnectionStatus.tsx" && ts.isTemplateExpression(expression) &&
      expression.head.text === "connection__label connection__label--" && expression.templateSpans.length === 1 &&
      ts.isIdentifier(expression.templateSpans[0].expression) && expression.templateSpans[0].expression.text === "status" &&
      expression.templateSpans[0].literal.text === "") return true;
  const choices=possibleClassNames(ts,expression);
  return choices !== null && choices.every(value=>!LEGACY_CLASS.test(value));
}
function isViteConfig(file) { return /^frontend\/vite\.config\.[cm]?[jt]s$/.test(file); }
function approvedViteConfig(ts, ast) {
  // Resolution config is an explicit reviewed boundary. Today it uses exactly the pinned
  // React plugin and the existing test object; no alias, plugin injection or config factory.
  if (ast.statements.length !== 3) return false;
  const [factory, plugin, config] = ast.statements;
  if (!ts.isImportDeclaration(factory) || factory.moduleSpecifier.text !== "vitest/config" ||
      !factory.importClause?.namedBindings || !ts.isNamedImports(factory.importClause.namedBindings) ||
      factory.importClause.namedBindings.elements.length !== 1 ||
      factory.importClause.namedBindings.elements[0].name.text !== "defineConfig" ||
      factory.importClause.namedBindings.elements[0].propertyName ||
      !ts.isImportDeclaration(plugin) || plugin.moduleSpecifier.text !== "@vitejs/plugin-react" ||
      plugin.importClause?.name?.text !== "react" || plugin.importClause.namedBindings ||
      !ts.isExportAssignment(config) || !ts.isCallExpression(config.expression) ||
      !ts.isIdentifier(config.expression.expression) || config.expression.expression.text !== "defineConfig" ||
      config.expression.arguments.length !== 1 || !ts.isObjectLiteralExpression(config.expression.arguments[0])) return false;
  const props=config.expression.arguments[0].properties;
  if (props.length !== 2 || !props.every(prop=>ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name))) return false;
  const plugins=props.find(prop=>prop.name.text==="plugins"), test=props.find(prop=>prop.name.text==="test");
  if (!plugins || !ts.isArrayLiteralExpression(plugins.initializer) || plugins.initializer.elements.length !== 1 ||
      !test || !ts.isObjectLiteralExpression(test.initializer)) return false;
  const react=plugins.initializer.elements[0];
  return ts.isCallExpression(react) && ts.isIdentifier(react.expression) && react.expression.text === "react" && react.arguments.length === 0;
}
function inspectSource(ts, file, source) {
  const errors = [];
  const isInward = INWARD_MODULES.includes(file);
  const isConnectivity = CONNECTIVITY_MODULES.includes(file);
  const isUi = isUiProduction(file);
  const migrated = isAppProduction(file);
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) errors.push("TypeScript/JavaScript source syntax invalid");
  if (isViteConfig(file) && !approvedViteConfig(ts,ast)) errors.push("frontend Vite config requires a reviewed static module boundary");
  if (!closedFacade(ts, ast, file)) errors.push("feature facade must expose only its named public entry");
  if (isUi && (ast.referencedFiles.length || ast.typeReferenceDirectives.length || ast.libReferenceDirectives.length)) errors.push("UI module uses reference directive");
  function inspectLiteral(node) {
    if (node && ts.isStringLiteralLike(node) && crosses(file, node.text)) {
      errors.push("frontend directly imports or references backend resource");
    }
  }
  function inspectModule(node, declaration) {
    inspectLiteral(node);
    if (migrated && node && ts.isStringLiteralLike(node)) {
      const target = resolveConsumerPath(file, node.text);
      const feature = featureName(target);
      if (feature && feature !== featureName(file) && !allowsFacadeImport(ts, target, declaration)) errors.push("consumer bypasses named public feature facade");
      const targetRole=appSourceRole(target);
      if (targetRole === "test" || (targetRole === "demo" && appSourceRole(file) !== "demo") ||
          /^frontend\/e2e(?:-integration)?(?:\/|$)/.test(target)) errors.push("application imports a demonstration or test source");
      if (!isInward && (node.text.startsWith(".") || node.text.startsWith("/src/")) && !target.startsWith("frontend/src/")) errors.push("consumer local import must stay in the scoped source root");
      if (!isInward && !node.text.startsWith(".") && !node.text.startsWith("/") &&
          !/^[a-z][a-z0-9+.-]*:/i.test(node.text) && !CONSUMER_PACKAGES.has(node.text)) errors.push("production import requires an approved package or relative facade");
      if (node.text === "react" && declaration && ts.isImportDeclaration(declaration)) {
        const clause=declaration.importClause;
        if (clause && (clause.name || (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)))) errors.push("consumer React imports must be named");
      }
      if (!isInward && !isConnectivity && (/^(?:@|~|#)\/|^src\/|^frontend\/src\//.test(node.text) ||
          (/^\/|^[a-z][a-z0-9+.-]*:/i.test(node.text) && !node.text.startsWith("/src/")))) errors.push("unreviewed consumer import alias or root");
      if (/^frontend\/src\/(?:components\/|styles\.css$)/.test(target) && !isInward && !isConnectivity) errors.push("consumer imports retired legacy visual source");
      if (node.text.includes("?") || node.text.includes("#")) {
        if (feature || target.startsWith("design-system/") || node.text.startsWith(UI_PACKAGE)) errors.push("consumer uses query or fragment on a protected module");
      }
    }
    if (file.startsWith("frontend/") && node && ts.isStringLiteralLike(node)) {
      const specifier = node.text.replaceAll("\\", "/");
      const relative = resolveConsumerPath(file, specifier);
      if (relative.startsWith("design-system/") || /^\/@fs\/.*\/design-system\//.test(specifier) ||
          (specifier.startsWith(UI_PACKAGE + "/") && !UI_PUBLIC.has(specifier))) errors.push("consumer bypasses public design-system exports");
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
      if (ts.isJsxNamespacedName(node.tagName) || (ts.isIdentifier(node.tagName) && /^[a-z]/.test(node.tagName.text) && !STRUCTURAL_TAGS.has(node.tagName.text))) errors.push("migrated view uses unapproved native visual element");
      if (node.attributes.properties.some(prop => ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name) && prop.name.text === "className" && !inspectClass(ts,file,prop))) errors.push("consumer uses retired or unchecked visual class");
      if (node.attributes.properties.some(prop => ts.isJsxSpreadAttribute(prop) ||
          (ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name) && ["style","dangerouslySetInnerHTML","fill","stroke"].includes(prop.name.text)))) errors.push("migrated view uses inline or unchecked visual props");
    }
    if (isUi && ts.isIdentifier(node) && UI_NO_EFFECT_IDENTIFIERS.has(node.text)) errors.push("UI module references forbidden effect/configuration identifier");
    if (RUNS_PURE.has(file) && ts.isIdentifier(node) && RUN_EFFECTS.has(node.text)) errors.push("pure run model references known effect/configuration identifier");
    if (RUNS_PURE.has(file) && ((ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text === "Math" && node.name.text === "random") ||
        (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Math" &&
        ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === "random"))) errors.push("pure run model reads nondeterministic randomness");
    if (migrated && ts.isIdentifier(node) && ["require","createElement"].includes(node.text)) errors.push("production consumer uses uninspectable runtime module or element construction");
    if (migrated && ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === "createElement") errors.push("production consumer uses computed element construction");
    if (isViteConfig(file) && (ts.isComputedPropertyName(node) || ts.isSpreadAssignment(node) ||
        ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && ["resolve","alias"].includes(node.name.text)))) errors.push("frontend Vite aliases require reviewed boundary configuration");
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) {
      inspectModule(node.moduleSpecifier, node);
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
        if (migrated && !isInward && !isConnectivity) errors.push("production consumer uses dynamic module loading");
        if (isUi) errors.push("UI module uses dynamic module loading");
      } else if (migrated && ts.isPropertyAccessExpression(e) &&
        ts.isMetaProperty(e.expression) && e.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
        ["glob", "globEager"].includes(e.name.text)) {
        errors.push("consumer uses Vite glob module loading");
      } else if (migrated && ((ts.isIdentifier(e) && e.text === "createElement") ||
        (ts.isPropertyAccessExpression(e) && e.name.text === "createElement"))) {
        errors.push("production consumer must use inspectable JSX");
      }
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "URL") {
      inspectLiteral(node.arguments?.[0]);
      if (isUi) errors.push("UI module uses asset URL construction");
    } else if ((isInward || isConnectivity || isUi) && ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      errors.push(`${isInward ? "inward" : isConnectivity ? "connectivity" : "UI"} module reads build configuration: ${path.posix.basename(file)}`);
    } else if (migrated && ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      // The sole app startup configuration read is explicit; no import.meta.url or dynamic glob.
      const parent=node.parent, owner=parent?.parent;
      if (file !== "frontend/src/main.tsx" || !parent || !ts.isPropertyAccessExpression(parent) || parent.name.text !== "env" ||
          !owner || !ts.isPropertyAccessExpression(owner) || owner.name.text !== "VITE_API_BASE_URL") errors.push("consumer uses unapproved import.meta capability");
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
  if (file.startsWith("frontend/") && (Object.hasOwn(options,"paths") || Object.hasOwn(options,"baseUrl") || Object.hasOwn(cfg,"extends"))) errors.push("frontend aliases require reviewed boundary configuration");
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

const HTML_ENTRIES = new Map([
  ["frontend/index.html","/src/main.tsx"], ["frontend/demo.html","/src/demo/main.tsx"],
  ...["app-theme","design-system","feed","space-session"].map(name=>["frontend/e2e/harness/"+name+".html","./"+name+".tsx"]),
]);
function inspectHtml(file, source) {
  const entry=HTML_ENTRIES.get(file);
  const match=/^\s*<!doctype html>\s*<html lang="pt-BR">\s*<head>([\s\S]*?)<\/head>\s*<body>\s*<div id="root"><\/div>\s*<script type="module" src="([^"]+)"><\/script>\s*<\/body>\s*<\/html>\s*$/i.exec(source);
  if (!entry || !match || match[2] !== entry) return ["frontend HTML must keep the approved root and entry script only"];
  const residual=match[1]
    .replace(/<meta charset="utf-8"\s*\/?>/gi,"")
    .replace(/<meta name="(?:viewport|robots|theme-color)" content="(?:width=device-width,\s*initial-scale=1(?:\.0)?|noindex|#142a4c)"\s*\/?>/gi,"")
    .replace(/<title>[^<>]*<\/title>/gi,"").trim();
  return residual ? ["frontend HTML contains unmanaged head content"] : [];
}

function safePath(file) {
  return "path-digest:" + crypto.createHash("sha256").update(file).digest("hex").slice(0,20);
}

function run(ts, root) {
  const names = execFileSync("git", ["ls-files", "-z"], { cwd: root }).toString("utf8").split("\0");
  const relevant = names.filter(file => file.startsWith("frontend/") && /\.(?:css|html)$/.test(file) || (file.startsWith("frontend/") || file.startsWith("design-system/")) &&
    (/\.(?:[cm]?js|jsx|ts|tsx|[cm]ts)$/.test(file) || /(?:^|\/)tsconfig(?:\.[^.]+)?\.json$/.test(file)));
  const knownTokens = relevant.some(file=>file.endsWith(".css")) ? readPublicTokens(ts, root) : null;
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
    const errors = file.endsWith(".css") ? inspectMigratedCss(text, knownTokens)
      : file.endsWith(".html") ? inspectHtml(file, text)
      : file.endsWith(".json") ? inspectConfig(ts, file, text) : inspectSource(ts, file, text);
    for (const error of errors) {
      console.error("FAIL", safePath(file), error);
      count++;
    }
  }
  if (relevant.length) for (const file of missingInwardModules(relevant)) {
    console.error("FAIL", `inward module missing: ${path.posix.basename(file)}`);
    count++;
  }
  if (relevant.length) for (const file of [...MIGRATED_VISUAL, ...MIGRATED_CSS, ...FEATURE_FACADES.keys(), ...SESSION_PUBLIC.keys(), RUNS_FACADE]) if (!relevant.includes(file)) {
    console.error("FAIL", safePath(file), "registered migrated view or facade missing");
    count++;
  }
  for (const file of names) if (file === "frontend/src/styles.css" || file.startsWith("frontend/src/components/") || /^frontend\/(?:src|public)\/.*\.(?:svg|png|jpe?g|gif|webp|ico|avif|woff2?|ttf)$/i.test(file)) {
    console.error("FAIL", safePath(file), "retired visual source must not return");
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

module.exports = { crosses, inspectSource, inspectConfig, inspectMigratedCss, readPublicTokens, inspectHtml, missingInwardModules, missingConnectivityModules, run };
if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error("pinned TypeScript compiler path required");
    process.exitCode = run(require(path.resolve(process.argv[2])), fs.realpathSync(process.cwd()));
  } catch {
    console.error("FAIL: frontend AST could not safely inspect checkout");
    process.exitCode = 1;
  }
}
