import { run } from '../proc.ts';
import { relativize } from '../results.ts';
import { tools } from '../toolchains.ts';
import { writeGoMod } from '../languages/go.ts';
import { CompileError, startAdapterProcess, type DebugAdapter } from './adapter.ts';
import { DapConnection } from './dap.ts';

/** Go: Delve's DAP server, testing the workspace's package with -test.run. */
export const goAdapter: DebugAdapter = {
  async start(ws, target, env) {
    await writeGoMod(ws);
    // Build first, so a compile error comes back as text, not as a failed launch.
    const b = await run(tools.go, ['test', '-c', '-gcflags=all=-N -l', '-o', '/dev/null', '.'], { cwd: ws.dir, env, timeoutMs: 60_000 });
    if (b.code !== 0) throw new CompileError("Your code doesn't compile.", relativize(ws, b.stderr || b.stdout).replace(/^# .*\n/gm, ''));
    const p = await startAdapterProcess(tools.dlv, ['dap', '--listen=127.0.0.1:0', '--log=false'], {
      cwd: ws.dir,
      env,
      portPattern: /listening at:?\s*\[?[\d.:a-f]*\]?:(\d+)/i,
    });
    const connection = await DapConnection.open(p.port);
    return {
      connection,
      launchArgs: {
        request: 'launch',
        mode: 'test',
        program: ws.dir,
        cwd: ws.dir,
        args: ['-test.run', `^${target.id}$`, '-test.v'],
        outputMode: 'remote',
        stopOnEntry: false,
        showGlobalVariables: false,
        hideSystemGoroutines: true,
        env,
      },
      dispose: () => {
        connection.close();
        p.kill();
      },
    };
  },
};
