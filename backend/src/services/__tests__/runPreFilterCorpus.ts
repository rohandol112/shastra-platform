/**
 * Runs the pre-filter corpus and reports the two failure modes separately.
 *
 *   npx tsx src/services/__tests__/runPreFilterCorpus.ts
 *
 * Exits non-zero on any failure so it can gate a deploy.
 */
import '../../config/env';
import { emailPreFilter } from '../emailPreFilter';
import { CORPUS } from './preFilterCorpus';

interface Failure {
  id: string;
  group: string;
  subject: string;
  kind: 'FALSE POSITIVE' | 'FALSE NEGATIVE';
}

function main(): void {
  const failures: Failure[] = [];
  const byGroup = new Map<string, { pass: number; total: number }>();

  for (const c of CORPUS) {
    const got = emailPreFilter.isRelevant(c.subject, c.from, c.body);
    const ok = got === c.expect;

    const g = byGroup.get(c.group) ?? { pass: 0, total: 0 };
    g.total++;
    if (ok) g.pass++;
    byGroup.set(c.group, g);

    if (!ok) {
      failures.push({
        id: c.id,
        group: c.group,
        subject: c.subject,
        // expect=false but got true → we would have paid Groq for junk.
        kind: c.expect ? 'FALSE NEGATIVE' : 'FALSE POSITIVE',
      });
    }
  }

  const mustSkip = CORPUS.filter((c) => !c.expect);
  const mustPass = CORPUS.filter((c) => c.expect);
  const falsePositives = failures.filter((f) => f.kind === 'FALSE POSITIVE');
  const falseNegatives = failures.filter((f) => f.kind === 'FALSE NEGATIVE');

  console.log(`\nCORPUS: ${CORPUS.length} emails  (${mustSkip.length} must skip, ${mustPass.length} must pass)\n`);

  console.log('Per group:');
  for (const [group, g] of [...byGroup.entries()].sort()) {
    const mark = g.pass === g.total ? 'ok  ' : 'FAIL';
    console.log(`  ${mark} ${group.padEnd(18)} ${g.pass}/${g.total}`);
  }

  if (failures.length > 0) {
    console.log('\nFailures:');
    for (const f of failures) {
      console.log(`  [${f.kind}] ${f.id} (${f.group}) — ${f.subject}`);
    }
  }

  const tokenWasteRate = ((falsePositives.length / mustSkip.length) * 100).toFixed(1);
  const missRate = ((falseNegatives.length / mustPass.length) * 100).toFixed(1);

  console.log(`\nFalse positives (wasted Groq calls): ${falsePositives.length}/${mustSkip.length}  (${tokenWasteRate}%)`);
  console.log(`False negatives (missed interviews): ${falseNegatives.length}/${mustPass.length}  (${missRate}%)`);
  console.log(failures.length === 0 ? '\nALL PASS\n' : `\n${failures.length} FAILURES\n`);

  process.exit(failures.length === 0 ? 0 : 1);
}

main();
