import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';

/**
 * Security check of 28 Dec 2026: a few taps at the same moment froze the whole server for 25 seconds. Inside a transaction the
 * code asked the pool for a second connection; with the pool's connections all held by such transactions, each waited for the
 * others. So inside `$transaction(async (tx) => …)` a code, the settings and an audit row are read and written with `tx`.
 */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.ts$/.test(f.name) && !/\.spec\.ts$/.test(f.name) ? [join(dir, f.name)] : []));

const SECOND_CONNECTION = /^this\.prisma\.(?!\$transaction)|\.generateCode$|^this\.pricing(Service)?\.current$|^this\.audit(Service)?\.log$|^this\.registrationSteps\./;

it('nothing inside a transaction asks the pool for a second connection', () => {
  const found: string[] = [];
  for (const file of files(join(__dirname, '../..'))) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('$transaction(')) continue;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node, tx: string | null): void => {
      let inside = tx;
      if (ts.isCallExpression(node)) {
        const called = node.expression.getText();
        if (tx && SECOND_CONNECTION.test(called) && !node.arguments.some((arg) => arg.getText() === tx || arg.getText() === 'prepared')) {
          found.push(`${file.split('/src/')[1]}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${called}`);
        }
        const body = node.arguments[0];
        if (called.endsWith('.$transaction') && body && ts.isArrowFunction(body)) inside = body.parameters[0]?.name.getText() ?? 'tx';
      }
      node.forEachChild((child) => visit(child, inside));
    };
    visit(source, null);
  }
  expect(found).toEqual([]);
});
