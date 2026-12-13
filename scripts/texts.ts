// Finds every sentence the screens can show, so that a test can prove that each one is translated.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const files = (d: string): string[] => readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
/** Written for developers, logs or the AI, never shown as a screen text. */
const SKIP = /i18n\/|server\/(ai|tools)\.ts$|mcp\/|db\/(schema|index)\.ts$/;
/** The same in every language, or a technical word. */
export const SAME = new Set(["WhatsApp", "CSV", "Excel", "PDF", "Globe Bridge CRM", "Globe Bridge", "Globe Bridge Solutions", "Solutions SHPK", "Anthropic (Claude)", "OpenAI (ChatGPT)", "Super Admin", "Safari", "Backspace"]);

export function collect() {
  const sure = new Map<string, string>(), maybe = new Map<string, string>();
  const add = (m: Map<string, string>, s: string, f: string) => { if (/[A-Za-z]{2}/.test(s) && !SAME.has(s) && !m.has(s)) m.set(s, f); };
  for (const f of files("src")) {
    const src = ts.createSourceFile(f, readFileSync(path.join(root, f), "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    /** String values an expression can have: a text, either side of a choice, or one value of a small table. */
    const values = (n: ts.Node): string[] => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
      if (ts.isConditionalExpression(n)) return [...values(n.whenTrue), ...values(n.whenFalse)];
      if (ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression(n)) return values(n.expression);
      if (ts.isBinaryExpression(n) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind)) return [...values(n.left), ...values(n.right)];
      if (ts.isElementAccessExpression(n)) return values(n.expression);
      if (ts.isObjectLiteralExpression(n)) return n.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? values(p.initializer) : []));
      return [];
    };
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        const name = n.expression.getText(src);
        if (name === "t" && n.arguments[0]) for (const v of values(n.arguments[0])) add(sure, v, f);
        if (name === "notify" && n.arguments[2]) for (const v of values(n.arguments[2])) add(sure, v, f);
      }
      if (ts.isNewExpression(n) && n.expression.getText(src) === "AppError" && n.arguments?.[0]) for (const v of values(n.arguments[0])) add(sure, v, f);
      if (ts.isPropertyAssignment(n) && ["ok", "label", "title"].includes(n.name.getText(src))) for (const v of values(n.initializer)) if (/^[A-Z]/.test(v)) add(sure, v, f);
      if (!SKIP.test(f) && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /^[A-Z][a-z]/.test(n.text) && !ts.isImportDeclaration(n.parent)) add(maybe, n.text, f);
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  for (const k of sure.keys()) maybe.delete(k);
  return { sure, maybe };
}
if (process.argv[1]?.endsWith("texts.ts")) {
  const { sure, maybe } = collect();
  console.log([...sure.keys()].join("\n")); console.log("=====MAYBE"); console.log([...maybe].map(([k, f]) => `${k}   <${f}>`).join("\n"));
}
