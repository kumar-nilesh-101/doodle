import { describe, expect, test } from 'vitest';
import type { Language, RunRequest, TestResult } from '@doodle/rounds';
import { runTests } from '../src/run.ts';

/** The same tiny problem in each language: a Counter with add(), and a stage-2 reset(). */
const SRC: Record<Language, Record<string, string>> = {
  java: {
    good: 'public class Counter { private int n; public int add(int k) { n += k; return n; } public void reset() { n = 0; } }',
    noReset: 'public class Counter { private int n; public int add(int k) { n += k; return n; } }',
    broken: 'public class Counter { public int add(int k) { return k }',
    loop: 'public class Counter { public int add(int k) { while (true) {} } public void reset() {} }',
  },
  ts: {
    good: 'export class Counter { private n = 0; add(k: number): number { this.n += k; return this.n; } reset(): void { this.n = 0; } }',
    noReset: 'export class Counter { private n = 0; add(k: number): number { this.n += k; return this.n; } }',
    broken: 'export class Counter { add(k: number): number { return k + } }',
    loop: 'export class Counter { add(k: number): number { while (true) {} } reset() {} }',
  },
  go: {
    good: 'package counter\n\ntype Counter struct{ n int }\n\nfunc (c *Counter) Add(k int) int { c.n += k; return c.n }\nfunc (c *Counter) Reset() { c.n = 0 }\n',
    noReset: 'package counter\n\ntype Counter struct{ n int }\n\nfunc (c *Counter) Add(k int) int { c.n += k; return c.n }\n',
    broken: 'package counter\n\ntype Counter struct{ n int }\n\nfunc (c *Counter) Add(k int) int { return k +  }\n',
    loop: 'package counter\n\ntype Counter struct{ n int }\n\nfunc (c *Counter) Add(k int) int { for {} }\nfunc (c *Counter) Reset() {}\n',
  },
};

const SOURCE_FILE: Record<Language, string> = { java: 'Counter.java', ts: 'counter.ts', go: 'counter.go' };

const TESTS: Record<Language, { base: [string, string]; hidden: [string, string]; reset: [string, string] }> = {
  java: {
    base: [
      'CounterBaseTest.java',
      `import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class CounterBaseTest {
  @Test void addsUp() { Counter c = new Counter(); System.out.println("adding"); c.add(2); assertEquals(5, c.add(3)); }
  @Test void wrongOnPurpose() { assertEquals(4, new Counter().add(3), "three is not four"); }
  @Test void throwsOnPurpose() { throw new IllegalStateException("boom"); }
}`,
    ],
    hidden: [
      'CounterBaseHiddenTest.java',
      `import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class CounterBaseHiddenTest {
  @Test void negative() { assertEquals(-1, new Counter().add(-1)); }
}`,
    ],
    reset: [
      'CounterResetTest.java',
      `import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class CounterResetTest {
  @Test void resets() { Counter c = new Counter(); c.add(4); c.reset(); assertEquals(1, c.add(1)); }
}`,
    ],
  },
  ts: {
    base: [
      'counter_base.test.ts',
      `import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Counter } from './counter.ts';
describe('Counter', () => {
  test('addsUp', () => { const c = new Counter(); console.log('adding'); c.add(2); assert.equal(c.add(3), 5); });
  test('wrongOnPurpose', () => { assert.equal(new Counter().add(3), 4, 'three is not four'); });
});
test('throwsOnPurpose', () => { throw new Error('boom'); });
`,
    ],
    hidden: [
      'counter_base_hidden.test.ts',
      `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Counter } from './counter.ts';
test('negative', () => { assert.equal(new Counter().add(-1), -1); });
`,
    ],
    reset: [
      'counter_reset.test.ts',
      `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Counter } from './counter.ts';
test('resets', () => { const c = new Counter(); c.add(4); (c as any).reset(); assert.equal(c.add(1), 1); });
`,
    ],
  },
  go: {
    base: [
      'counter_base_test.go',
      `package counter

import (
	"fmt"
	"testing"
)

func TestAddsUp(t *testing.T) {
	c := &Counter{}
	fmt.Println("adding")
	c.Add(2)
	if got := c.Add(3); got != 5 {
		t.Fatalf("got %d, want 5", got)
	}
}

func TestWrongOnPurpose(t *testing.T) {
	if got := (&Counter{}).Add(3); got != 4 {
		t.Errorf("three is not four: got %d", got)
	}
}

func TestThrowsOnPurpose(t *testing.T) {
	panic("boom")
}
`,
    ],
    hidden: [
      'counter_base_hidden_test.go',
      `package counter

import "testing"

func TestNegative(t *testing.T) {
	if got := (&Counter{}).Add(-1); got != -1 {
		t.Fatalf("got %d", got)
	}
}
`,
    ],
    reset: [
      'counter_reset_test.go',
      `package counter

import "testing"

func TestResets(t *testing.T) {
	c := &Counter{}
	c.Add(4)
	c.Reset()
	if got := c.Add(1); got != 1 {
		t.Fatalf("got %d", got)
	}
}
`,
    ],
  },
};

const file = (path: string, content: string) => ({ path, content });

function request(lang: Language, impl: keyof (typeof SRC)['java'], o: { hidden?: boolean; reset?: boolean; baseOnly?: boolean; timeoutMs?: number } = {}): RunRequest {
  const t = TESTS[lang];
  const tests: RunRequest['tests'] = [{ stage: 'base', files: [file(...t.base)] }];
  if (o.hidden) tests.push({ stage: 'base', hidden: true, files: [file(...t.hidden)] });
  if (o.reset) tests.push({ stage: 'reset', files: [file(...t.reset)] });
  return { language: lang, files: [file(SOURCE_FILE[lang], SRC[lang][impl])], tests, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) };
}

const byName = (tests: TestResult[]) => Object.fromEntries(tests.map((t) => [t.name.replace(/^Test/, '').replace(/^./, (c) => c.toLowerCase()), t]));

describe.each(['java', 'ts', 'go'] as Language[])('%s', (lang) => {
  test('passes, fails and errors are told apart, by stage, with output', async () => {
    const r = await runTests(request(lang, 'good', { hidden: true, reset: true }));
    expect(r.compiled).toBe(true);
    const t = byName(r.tests);
    expect(Object.keys(t).sort()).toEqual(['addsUp', 'negative', 'resets', 'throwsOnPurpose', 'wrongOnPurpose']);
    expect(t.addsUp).toMatchObject({ stage: 'base', status: 'passed' });
    expect(t.addsUp.hidden).toBeUndefined();
    expect(t.wrongOnPurpose.status).toBe('failed');
    expect(t.wrongOnPurpose.message).toMatch(/three is not four/);
    expect(['failed', 'error']).toContain(t.throwsOnPurpose.status);
    expect(t.throwsOnPurpose.message).toMatch(/boom/);
    expect(t.negative).toMatchObject({ stage: 'base', hidden: true, status: 'passed' });
    expect(t.resets).toMatchObject({ stage: 'reset', status: 'passed' });
    expect(r.stdout).toMatch(/adding/);
    // Ordered by group: base public, base hidden, reset.
    expect(r.tests.at(-1)!.stage).toBe('reset');
    expect(r.tests.map((x) => x.id).every(Boolean)).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/doodle-run-/);
  }, 60_000);

  test('code that does not compile runs nothing', async () => {
    const r = await runTests(request(lang, 'broken'));
    expect(r.compiled).toBe(false);
    expect(r.compileOutput).toMatch(new RegExp(SOURCE_FILE[lang].replace('.', '\\.')));
    expect(r.compileOutput).not.toMatch(/doodle-run-/);
    expect(r.tests).toEqual([]);
  }, 60_000);

  test("a test file that doesn't compile against your code fails only its own tests", async () => {
    const r = await runTests(request(lang, 'noReset', { reset: true }));
    expect(r.compiled).toBe(true);
    const t = byName(r.tests);
    expect(t.addsUp.status).toBe('passed');
    expect(['error', 'failed']).toContain(t.resets.status);
    expect(t.resets.stage).toBe('reset');
  }, 60_000);

  test('an endless loop times out and its tests are errors', async () => {
    const r = await runTests(request(lang, 'loop', { timeoutMs: 6_000 }));
    expect(r.compiled).toBe(true);
    expect(r.tests.length).toBe(3);
    expect(r.tests.every((x) => x.status !== 'passed')).toBe(true);
    expect(r.durationMs).toBeLessThan(15_000);
  }, 60_000);
});
