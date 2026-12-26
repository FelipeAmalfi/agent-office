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

function inspectSource(ts, file, source) {
  const errors = [];
  const isInward = INWARD_MODULES.includes(file);
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) errors.push("TypeScript/JavaScript source syntax invalid");
  function inspectLiteral(node) {
    if (node && ts.isStringLiteralLike(node) && crosses(file, node.text)) {
      errors.push("frontend directly imports or references backend resource");
    }
  }
  function inspectModule(node) {
    inspectLiteral(node);
    if (isInward && pointsOutward(ts, file, node)) {
      errors.push(`inward module imports outside the core: ${path.posix.basename(file)}`);
    }
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) {
      inspectModule(node.moduleSpecifier);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      inspectModule(node.moduleReference.expression);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      inspectModule(node.argument.literal);
    } else if (ts.isCallExpression(node)) {
      const e = node.expression;
      if (e.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(e) && e.text === "require") ||
          (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) &&
           e.expression.text === "require" && e.name.text === "resolve")) {
        inspectModule(node.arguments[0]);
      }
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "URL") {
      inspectLiteral(node.arguments?.[0]);
    } else if (isInward && ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      errors.push(`inward module reads build configuration: ${path.posix.basename(file)}`);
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
  const relevant = names.filter(file => file.startsWith("frontend/") &&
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
  if (!relevant.length) console.log("Frontend AST: NOT APPLICABLE (no tracked JS/TS source or tsconfig)");
  else console.log("Frontend AST inspected", relevant.length, "tracked files");
  return count ? 1 : 0;
}

module.exports = { crosses, inspectSource, inspectConfig, missingInwardModules, run };
if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error("pinned TypeScript compiler path required");
    process.exitCode = run(require(path.resolve(process.argv[2])), fs.realpathSync(process.cwd()));
  } catch {
    console.error("FAIL: frontend AST could not safely inspect checkout");
    process.exitCode = 1;
  }
}
