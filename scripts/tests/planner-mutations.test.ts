import test from 'node:test';
import assert from 'node:assert/strict';
import { meetsPlannerTarget, mutationRange } from '../planner-mutations.ts';

test('planner ranges follow named functions and hook callbacks when lines move', () => {
  const source = '// changes\nfunction changes(){\n const handler=useCallback(()=>{\n return 1;\n }, []);\n}';
  assert.equal(mutationRange('test.tsx', source, 'changes'), 'test.tsx:2-6');
  assert.equal(mutationRange('test.tsx', '\n' + source, 'handler'), 'test.tsx:4-6');
  assert.throws(() => mutationRange('test.ts', '', 'missing'), /found 0/);
  assert.throws(() => mutationRange('test.ts', source + '\n' + source, 'changes'), /found 2/);
});
test('planner sample requires measured kills without errors or timeouts', () => {
  const nine = Array<string>(9).fill('Killed');
  assert.ok(meetsPlannerTarget([...nine, 'Survived']));
  assert.ok(!meetsPlannerTarget([...nine, 'Survived', 'NoCoverage']));
  assert.ok(!meetsPlannerTarget([]));
  for (const status of ['Timeout', 'CompileError', 'RuntimeError'])
    assert.ok(!meetsPlannerTarget([...nine, status]));
});
