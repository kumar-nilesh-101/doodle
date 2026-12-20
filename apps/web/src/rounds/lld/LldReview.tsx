import clsx from 'clsx';
import { useState } from 'react';
import { Button, Spinner } from '../../components/ui';
import { api, type ReviewData } from '../../lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { CodeView } from './CodeView';

export function LldAttemptView({ data }: { data: ReviewData }) {
  const a = data.attempt;
  const qc = useQueryClient();
  const [tab, setTab] = useState<'tests' | 'code'>('tests');
  const own = a.files.filter((f) => !f.readonly);
  const [sel, setSel] = useState(own[0]?.path ?? '');
  const tests = data.hiddenRun?.tests ?? [];
  const failing = tests.filter((t) => t.status !== 'passed');

  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="flex items-center gap-1 border-b border-line bg-panel px-2.5 py-2">
        <span className="px-1.5 text-[13px] font-semibold">Your attempt</span>
        <span className="text-xs text-faint">read-only</span>
        <div className="flex-1" />
        {(['tests', 'code'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} className={clsx('rounded-md px-2.5 py-1 text-xs capitalize', tab === t ? 'bg-line text-fg' : 'text-muted hover:text-fg')}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'tests' ? (
        <div className="flex flex-col gap-2.5 p-4">
          {data.hiddenState === 'pending' && (
            <p className="m-0 flex items-center gap-2 text-sm text-muted">
              <Spinner /> Running all tests, hidden ones included…
            </p>
          )}
          {data.hiddenState === 'error' && (
            <div className="flex items-center gap-3 text-sm text-fail">
              The test run failed (is the runner up?).
              <Button
                variant="secondary"
                onClick={async () => {
                  await api(`/attempts/${a.id}/hidden/retry`, { method: 'POST' });
                  qc.invalidateQueries({ queryKey: ['review', a.id] });
                }}
              >
                Retry
              </Button>
            </div>
          )}
          {data.hiddenRun && !data.hiddenRun.compiled && (
            <pre className="font-code m-0 rounded-lg border border-[#3a2220] bg-[#1d1414] p-3 text-xs whitespace-pre-wrap text-[#e9c3bd]">{data.hiddenRun.compileOutput}</pre>
          )}
          {(a.stages ?? []).map((s) => {
            const pub = tests.filter((t) => t.stage === s.id && !t.hidden);
            const hid = tests.filter((t) => t.stage === s.id && t.hidden);
            const count = (xs: typeof tests) => (xs.length ? `${xs.filter((t) => t.status === 'passed').length}/${xs.length}` : '—');
            const allOk = [...pub, ...hid].every((t) => t.status === 'passed');
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-3.5 rounded-[10px] border border-[#202227] px-3 py-2.5">
                <span className={clsx('flex-[1_1_200px] text-sm', s.unlocked ? 'text-fg' : 'text-faint')}>
                  {s.index === 0 ? 'Base' : `Follow-up ${s.index}`}: {s.title}
                </span>
                {s.unlocked ? (
                  <>
                    <span className="w-[110px] font-mono text-[13px] text-muted">public {count(pub)}</span>
                    <span className={clsx('w-[110px] font-mono text-[13px]', !hid.length ? 'text-faint' : allOk ? 'text-pass' : 'text-medium')}>hidden {count(hid)}</span>
                  </>
                ) : (
                  <span className="font-mono text-[13px] text-faint">not reached</span>
                )}
              </div>
            );
          })}
          {failing.map((t) => (
            <div key={`${t.stage}/${t.name}/${t.hidden}`} className="rounded-lg border border-[#3a2220] bg-[#1d1414] px-3 py-2">
              <div className="font-code text-xs text-[#ffb3a8]">
                {t.hidden ? 'hidden' : 'public'} · {t.name}
              </div>
              {t.message && <pre className="font-code m-0 mt-1 text-xs leading-relaxed whitespace-pre-wrap text-[#e9c3bd]">{t.message}</pre>}
            </div>
          ))}
        </div>
      ) : (
        <div>
          <div className="flex overflow-x-auto border-b border-line-soft bg-bg">
            {own.map((f) => (
              <button
                key={f.path}
                onClick={() => setSel(f.path)}
                className={clsx('h-9 border-r border-line-soft px-3 font-mono text-xs whitespace-nowrap', f.path === sel ? 'bg-sunken text-fg' : 'text-muted hover:text-fg')}
              >
                {f.path}
              </button>
            ))}
          </div>
          {own.find((f) => f.path === sel) && <CodeView path={sel} content={own.find((f) => f.path === sel)!.content} maxHeight={480} />}
        </div>
      )}
    </div>
  );
}
