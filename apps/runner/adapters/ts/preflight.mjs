// Loads each of your files once, so a syntax error (or a TypeScript feature Node can't strip,
// such as an enum) is reported as a compile error with its location instead of as a failed test.
import { pathToFileURL } from 'node:url';

let failed = false;
for (const f of process.argv.slice(2)) {
  try {
    await import(pathToFileURL(f).href);
  } catch (e) {
    failed = true;
    console.error(e?.stack ?? String(e));
    console.error('');
  }
}
process.exit(failed ? 1 : 0);
