import { readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import ts from 'typescript';

const targets = [
  ['src/components/planner/calendarDraft.ts', 'isFixed', 'collisions'],
  ['src/components/planner/RevisionChanges.tsx', 'changes'],
  ['src/hooks/use-planner-draft.ts', 'openAlternative'],
] as const;

// Recompute source ranges as code moves. A renamed or ambiguous target must
// fail loudly instead of silently checking unrelated lines.
export function mutationRange(file: string, source: string, name: string) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const matches: ts.Node[] = [];
  function visit(node: ts.Node) {
    if (
      (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      node.name.text === name
    )
      matches.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (matches.length !== 1) throw new Error(`Expected one ${name} in ${file}, found ${matches.length}`);
  const line = (offset: number) => tree.getLineAndCharacterOfPosition(offset).line + 1;
  return `${file}:${line(matches[0].getStart(tree))}-${line(matches[0].end)}`;
}

export function meetsPlannerTarget(statuses: string[]) {
  return (
    statuses.length > 0 &&
    statuses.every((s) => ['Killed', 'Survived', 'NoCoverage'].includes(s)) &&
    statuses.filter((s) => s === 'Killed').length * 10 >= statuses.length * 9
  );
}

if (import.meta.main) {
  process.chdir(resolve(import.meta.dirname, '../apps/desktop/ui'));
  const mutate = targets.flatMap(([file, ...names]) => {
    const source = readFileSync(file, 'utf8');
    return names.map((name) => mutationRange(file, source, name));
  });
  const { Stryker } = await import('@stryker-mutator/core');
  const report = 'reports/mutation/planner';
  const results = await new Stryker({
    mutate,
    configFile: 'stryker.config.json',
    jsonReporter: { fileName: report + '.json' },
    htmlReporter: { fileName: report + '.html' },
  }).runMutationTest();
  for (const [file] of targets) {
    const group = results.filter(
      (item) => relative(process.cwd(), item.fileName).replaceAll('\\', '/') === file,
    );
    const statuses = group.map((item) => item.status);
    console.log(file, statuses.filter((s) => s === 'Killed').length, 'of', group.length, 'killed');
    for (const item of group.filter((row) => row.status !== 'Killed')) {
      console.log(' ', item.location.start.line, item.mutatorName, item.status);
    }
    if (!meetsPlannerTarget(statuses)) process.exitCode = 1;
  }
}
