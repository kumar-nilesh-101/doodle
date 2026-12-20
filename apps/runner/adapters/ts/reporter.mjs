// node --test reporter: one JSON line per finished test, plus output, for the runner to parse.
// Suites (describe) are left out: their tests report themselves.
export default async function* reporter(source) {
  for await (const e of source) {
    const d = e.data ?? {};
    switch (e.type) {
      case 'test:pass':
      case 'test:fail': {
        const det = d.details ?? {};
        const err = det.error;
        let message;
        if (err) {
          const cause = err.cause ?? err;
          message = cause?.stack ?? cause?.message ?? String(cause);
          if (err.failureType === 'testTimeoutFailure') message = 'Timed out.';
        }
        yield JSON.stringify({
          t: e.type === 'test:pass' ? (d.skip ? 'skip' : 'pass') : 'fail',
          name: d.name,
          nesting: d.nesting,
          file: d.file,
          line: d.line,
          kind: det.type,
          failureType: err?.failureType,
          ms: det.duration_ms,
          message,
        }) + '\n';
        break;
      }
      case 'test:stdout':
      case 'test:stderr':
        yield JSON.stringify({ t: e.type === 'test:stdout' ? 'out' : 'err', file: d.file, message: d.message }) + '\n';
        break;
    }
  }
}
