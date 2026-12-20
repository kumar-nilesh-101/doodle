import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { run } from '../proc.ts';
import { tools } from '../toolchains.ts';
import { compileJava, className } from '../languages/java.ts';
import { CompileError, startAdapterProcess, type DebugAdapter } from './adapter.ts';
import { DapConnection } from './dap.ts';

/** Compiles adapters/java/DapServer.java once (the Docker image does it at build time). */
let building: Promise<void> | null = null;
export function ensureJavaAdapter(): Promise<void> {
  building ??= (async () => {
    const src = join(tools.javaAdapterSrc, 'DapServer.java');
    const out = join(tools.javaAdapterDir, 'DapServer.class');
    const [s, o] = await Promise.all([stat(src), stat(out).catch(() => null)]);
    if (o && o.mtimeMs >= s.mtimeMs) return;
    await mkdir(tools.javaAdapterDir, { recursive: true });
    const r = await run(tools.javac, ['--add-modules', 'jdk.jdi', '-d', tools.javaAdapterDir, src], { cwd: tools.javaAdapterDir, env: { PATH: process.env.PATH ?? '' }, timeoutMs: 60_000 });
    if (r.code !== 0) throw new Error(`The Java debug adapter didn't compile:\n${r.stderr}`);
  })().catch((e) => {
    building = null;
    throw e;
  });
  return building;
}

/** Java: our JDI-based DAP server, launching the JUnit console launcher on one test method. */
export const javaAdapter: DebugAdapter = {
  async start(ws, target, env) {
    const [c] = await Promise.all([compileJava(ws, () => 60_000), ensureJavaAdapter()]);
    if (!c.ok) throw new CompileError("Your code doesn't compile.", c.output);
    const broken = [...c.broken.values()][0];
    if (broken) throw new CompileError("This test doesn't compile against your code.", broken);
    const p = await startAdapterProcess(tools.java, ['--add-modules', 'jdk.jdi', '-Xmx128m', '-XX:+UseSerialGC', '-cp', tools.javaAdapterDir, 'DapServer'], {
      cwd: ws.dir,
      env,
      portPattern: /listening at [\d.]+:(\d+)/,
    });
    const connection = await DapConnection.open(p.port);
    const method = target.id.split('#')[1];
    return {
      connection,
      launchArgs: {
        mainClass: 'org.junit.platform.console.ConsoleLauncher',
        classpath: [tools.junitJar, c.main, c.test].join(':'),
        args: ['execute', '--disable-banner', '--disable-ansi-colors', '--details=tree', '--select-method', `${className(target.file)}#${method}`],
        vmArgs: ['-Xmx384m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1'],
        sourceRoot: ws.dir,
        ...(process.env.JAVA_HOME ? { javaHome: process.env.JAVA_HOME } : {}),
      },
      dispose: () => {
        connection.close();
        p.kill();
      },
    };
  },
};
