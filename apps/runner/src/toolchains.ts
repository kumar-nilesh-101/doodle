import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const RUNNER_ROOT = resolve(here, '..');
const local = join(RUNNER_ROOT, '.toolchains');

/** Where each tool lives. The Docker image sets these; locally they default to PATH and .toolchains/. */
export const tools = {
  java: process.env.JAVA_BIN ?? (process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java'),
  javac: process.env.JAVAC_BIN ?? (process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'javac') : 'javac'),
  junitJar: process.env.JUNIT_JAR ?? join(local, 'junit-console.jar'),
  node: process.env.NODE_BIN ?? process.execPath,
  go: process.env.GO_BIN ?? 'go',
  dlv: process.env.DLV_BIN ?? 'dlv',
  jsDebugDir: process.env.JS_DEBUG_DIR ?? join(local, 'js-debug'),
  javaAdapterDir: process.env.JAVA_ADAPTER_DIR ?? join(local, 'java-adapter'),
  javaAdapterSrc: join(RUNNER_ROOT, 'adapters', 'java'),
  tsReporter: join(RUNNER_ROOT, 'adapters', 'ts', 'reporter.mjs'),
  tsPreflight: join(RUNNER_ROOT, 'adapters', 'ts', 'preflight.mjs'),
};

/** Go's build cache is shared between runs (that's what keeps a Go run around a second). */
const goCache = process.env.GOCACHE ?? join(tmpdir(), 'doodle-gocache');
if (!existsSync(goCache)) mkdirSync(goCache, { recursive: true });

/**
 * The environment every child process gets: nothing from the runner's own environment except
 * PATH, so a secret in the runner's env can't leak into user code.
 */
export function childEnv(home: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: home,
    TMPDIR: join(home, '.tmp'),
    LANG: 'C.UTF-8',
    ...(process.env.JAVA_HOME ? { JAVA_HOME: process.env.JAVA_HOME } : {}),
    GOCACHE: goCache,
    GOPATH: join(home, '.gopath'),
    GOFLAGS: '-mod=mod',
    GOPROXY: 'off',
    GOTOOLCHAIN: 'local',
    GOTELEMETRY: 'off',
    CGO_ENABLED: '0',
    NO_COLOR: '1',
    NODE_NO_WARNINGS: '1',
    ...extra,
  };
}
