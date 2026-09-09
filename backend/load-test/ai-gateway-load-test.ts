import { AIGateway } from '../src/services/ai/aiGateway';
import { setFallbackProvider } from '../src/services/ai/aiProvider';

// Force mock provider for deterministic offline benchmarking
setFallbackProvider('mock');

interface RequestMetrics {
  userId: string;
  durationMs: number;
  firstTokenMs: number | null;
  success: boolean;
  error?: string;
}

const requestsPerUser = 1;

function percentile(values: number[], percentileValue: number): number {
  if (values.length === 0) return 0;
  const index = Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * percentileValue) - 1));
  return values[index] || 0;
}

async function runBenchmark(concurrentUsers: number) {
  console.log(`\n======================================================`);
  console.log(`Starting AI Gateway Load Benchmark (provider=mock, application concurrency only)`);
  console.log(`Concurrent Users: ${concurrentUsers} | Requests per User: 1`);
  console.log(`Total Scheduled Requests: ${concurrentUsers}`);
  console.log(`======================================================`);

  const gateway = new AIGateway();
  const startTime = Date.now();
  const metrics: RequestMetrics[] = [];

  const userPromises = Array.from({ length: concurrentUsers }, async (_, uIdx) => {
    const userId = `load_test_user_${uIdx + 1}`;
    for (let r = 0; r < requestsPerUser; r++) {
      const reqStart = Date.now();
      let firstTokenMs: number | null = null;
      try {
        const stream = gateway.streamChat(userId, [
          { role: 'user', content: `Benchmark query from user ${userId}` },
        ], { maxTokens: 64, timeoutMs: 10_000 });
        for await (const _chunk of stream) {
          if (firstTokenMs === null) firstTokenMs = Date.now() - reqStart;
        }
        metrics.push({
          userId,
          durationMs: Date.now() - reqStart,
          firstTokenMs,
          success: true,
        });
      } catch (err: any) {
        metrics.push({
          userId,
          durationMs: Date.now() - reqStart,
          firstTokenMs,
          success: false,
          error: err.message,
        });
      }
    }
  });

  await Promise.all(userPromises);
  const totalDurationMs = Date.now() - startTime;

  const successful = metrics.filter((m) => m.success);
  const failed = metrics.filter((m) => !m.success);
  const durations = successful.map((m) => m.durationMs).sort((a, b) => a - b);
  const firstTokens = successful.map((m) => m.firstTokenMs).filter((value): value is number => value !== null).sort((a, b) => a - b);

  const min = durations[0] || 0;
  const max = durations[durations.length - 1] || 0;
  const avg = durations.length > 0 ? (durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(1) : 0;
  const p95 = percentile(durations, 0.95);
  const firstTokenP95 = percentile(firstTokens, 0.95);
  const stats = gateway.getStats();
  const rps = totalDurationMs > 0 ? ((successful.length / totalDurationMs) * 1000).toFixed(1) : '0.0';

  console.log(`Completed in: ${(totalDurationMs / 1000).toFixed(2)}s`);
  console.log(`Success Count: ${successful.length} / ${metrics.length} (${((successful.length / metrics.length) * 100).toFixed(1)}%)`);
  if (failed.length > 0) {
    console.log(`Failed Count: ${failed.length} (Sample error: ${failed[0].error})`);
  }
  console.log(`Latency (ms): min=${min} | avg=${avg} | p95=${p95} | max=${max}`);
  console.log(`First-token latency (ms): p95=${firstTokenP95}`);
  console.log(`Queue delay (ms): avg=${stats.averageQueueDelayMs}`);
  console.log(`Throughput: ${rps} requests/sec`);
  console.log(`Gateway Final Stats:`, stats);

  return { totalDurationMs, successful: successful.length, failed: failed.length, avg, p95, firstTokenP95, queueDelayMs: stats.averageQueueDelayMs, rps };
}

async function main() {
  try {
    const results = [];
    for (const concurrentUsers of [25, 50, 100]) {
      results.push({ concurrentUsers, ...(await runBenchmark(concurrentUsers)) });
    }

    const failures = results.reduce((sum, result) => sum + result.failed, 0);
    console.log('\nStage summary:');
    for (const result of results) {
      console.log(`${result.concurrentUsers} users: success=${result.successful}, failed=${result.failed}, queue-p95=${result.queueDelayMs}ms, first-token-p95=${result.firstTokenP95}ms, total-p95=${result.p95}ms, throughput=${result.rps} req/s`);
    }
    if (failures > 0) throw new Error(`${failures} load-test request(s) failed`);

    console.log('\n[LOAD TEST PASSED] AI Gateway successfully processed all load stages with zero deadlocks.');
    process.exit(0);
  } catch (err) {
    console.error('[LOAD TEST FAILED]:', err);
    process.exit(1);
  }
}

main();
