import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../proc.ts';
import { relativize } from '../results.ts';
import { tools } from '../toolchains.ts';
import { NODE_FLAGS } from '../languages/ts.ts';
import { CompileError, startAdapterProcess, type DebugAdapter } from './adapter.ts';
import { DapConnection, type DapMessage } from './dap.ts';

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * TypeScript: vscode-js-debug's standalone DAP server running `node --test` on the one file,
 * filtered to the one test, in-process (no per-file child process to chase).
 *
 * js-debug talks to its client in two layers: the first session launches Node, then asks the
 * client (with a `startDebugging` request) to open a second session for the actual process.
 * The runner drives the first itself; the browser's session is the second.
 */
export const tsAdapter: DebugAdapter = {
  async start(ws, target, env) {
    const sources = ws.sources.filter((f) => /\.(ts|mts|js|mjs)$/.test(f)).map((f) => join(ws.dir, f));
    if (sources.length) {
      const p = await run(tools.node, [...NODE_FLAGS, tools.tsPreflight, ...sources], { cwd: ws.dir, env, timeoutMs: 10_000 });
      if (p.code !== 0) throw new CompileError("Your code doesn't load.", relativize(ws, p.stderr || p.stdout));
    }
    const name = target.id.slice(target.id.indexOf('::') + 2);
    const p = await startAdapterProcess(tools.node, [join(tools.jsDebugDir, 'src', 'dapDebugServer.js'), '0', '127.0.0.1'], {
      cwd: ws.dir,
      // js-debug makes Unix sockets in TMPDIR; the workspace's path is too long for one on macOS.
      env: { ...env, NODE_OPTIONS: '', TMPDIR: tmpdir() },
      portPattern: /listening at [\d.]+:(\d+)/,
    });
    const parent = await DapConnection.open(p.port);
    const child = new Promise<{ config: Record<string, unknown>; req: DapMessage }>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('The Node debugger did not start the test.')), 20_000);
      parent.onMessage = (m) => {
        if (m.type === 'request' && m.command === 'startDebugging') {
          clearTimeout(t);
          parent.respond(m, true);
          resolve({ config: (m.arguments?.configuration ?? {}) as Record<string, unknown>, req: m });
        } else if (m.type === 'request') {
          parent.respond(m, false, {}, 'unsupported');
        }
      };
    });
    const dispose = () => {
      parent.close();
      p.kill();
    };
    try {
      await parent.request('initialize', {
        clientID: 'doodle',
        adapterID: 'pwa-node',
        pathFormat: 'path',
        linesStartAt1: true,
        columnsStartAt1: true,
        supportsStartDebuggingRequest: true,
        supportsVariableType: true,
      });
      const initialized = new Promise<void>((resolve) => {
        const prev = parent.onMessage;
        parent.onMessage = (m) => {
          if (m.type === 'event' && m.event === 'initialized') resolve();
          prev(m);
        };
      });
      const launched = parent.request(
        'launch',
        {
          type: 'pwa-node',
          request: 'launch',
          name: 'test',
          cwd: ws.dir,
          runtimeExecutable: tools.node,
          runtimeArgs: [...NODE_FLAGS, '--test', '--test-isolation=none', '--test-reporter=spec', `--test-name-pattern=^${escapeRegex(name)}$`],
          program: join(ws.dir, target.file),
          env,
          console: 'internalConsole',
          outputCapture: 'std',
          autoAttachChildProcesses: false,
          skipFiles: ['<node_internals>/**'],
          sourceMaps: false,
          resolveSourceMapLocations: [],
        },
        30_000,
      );
      await initialized;
      await parent.request('configurationDone');
      await launched;
      const { config } = await child;
      const connection = await DapConnection.open(p.port);
      return {
        connection,
        launchArgs: config,
        initializeArgs: { adapterID: 'pwa-node', supportsStartDebuggingRequest: false },
        sideEvents: (send) => {
          parent.onMessage = (m) => {
            if (m.type === 'request') return parent.respond(m, m.command === 'startDebugging');
            if (m.type !== 'event' || m.event !== 'output') return;
            const text = String(m.body?.output ?? '');
            if (m.body?.category === 'telemetry' || /^(Debugger attached\.|Waiting for the debugger to disconnect)/.test(text)) return;
            send(m);
          };
        },
        reverseRequest: (m) => {
          // A worker thread or another process asking for its own session: not followed.
          if (m.command === 'startDebugging') {
            connection.respond(m, true);
            return true;
          }
          return false;
        },
        dispose: () => {
          connection.close();
          dispose();
        },
      };
    } catch (e) {
      dispose();
      throw e;
    }
  },
};
