import path from 'node:path';
import { GM_PORT, LOOPBACK, PUBLIC_PORT } from './config.ts';
import type { StopReason } from './eventLog.ts';
import { startRelay } from './relay.ts';
import { startTunnel } from './tunnel.ts';

// Settings come from the environment, which the launcher sets for the container.
// Without them the relay runs for development: loopback only, data in selfhost/.local, no idle stop.
const env = process.env;
function minutes(name: 'IDLE_STOP_MINUTES' | 'IDLE_START_MINUTES'): number | null {
  const value = env[name];
  if (value === undefined) return null;
  const parsed = Number(value);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  console.error(`${name} must be a positive number, got: ${value}`);
  process.exit(1);
}
// Turned-over files each log keeps (feedback, reports, the relay's journal); unset: the relay's default.
function keptLogFiles(): number | undefined {
  const value = env.LOG_KEEP_FILES;
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 0) return parsed;
  console.error(`LOG_KEEP_FILES must be a whole number, 0 or more, got: ${value}`);
  process.exit(1);
}
// After everyone left the relay waits IDLE_STOP_MINUTES; before anyone came, IDLE_START_MINUTES.
const idleMinutes = minutes('IDLE_STOP_MINUTES');
const startMinutes = minutes('IDLE_START_MINUTES') ?? idleMinutes;

const relay = await startRelay({
  host: env.RELAY_HOST ?? LOOPBACK,
  gmPort: GM_PORT,
  publicPort: PUBLIC_PORT,
  dataDir: env.DATA_DIR ?? path.join(import.meta.dirname, '..', '.local'),
  playerOrigin: env.PLAYER_ORIGIN ?? 'https://vtt.kunlab.cc',
  idleStopMs: idleMinutes === null ? null : idleMinutes * 60_000,
  firstIdleStopMs: idleMinutes === null || startMinutes === null ? null : startMinutes * 60_000,
  keptLogFiles: keptLogFiles(),
  onIdle: () => stop(0, 'idle'),
});

// In the container the relay starts the campaign's tunnel itself: one stops, both stop, so an idle
// stop also closes the public address, and a tunnel that dies does not leave a relay nobody reaches.
const tunnelToken = env.TUNNEL_TOKEN;
delete process.env.TUNNEL_TOKEN;
const tunnel = tunnelToken === undefined || tunnelToken === '' ? null : startTunnel(tunnelToken, (code) => {
  stop(1, 'tunnel', String(code ?? 'did not start'));
});

/** Every stop leaves a dated line in the relay's journal (`relay.jsonl`) and in Docker's logs first. */
let stopped = false;
function stop(code: number, reason: StopReason, detail?: string): void {
  if (stopped) return;
  stopped = true;
  tunnel?.kill('SIGTERM');
  void relay.stopping(reason, detail).finally(() => process.exit(code));
}
process.on('SIGTERM', () => stop(0, 'signal', 'SIGTERM'));
process.on('SIGINT', () => stop(0, 'signal', 'SIGINT'));
const host = env.RELAY_HOST ?? LOOPBACK;
console.log(`GM side      http://${host}:${relay.gmPort}`);
console.log(`Public side  http://${host}:${relay.publicPort}  (forwarded by the tunnel)`);
console.log(`Campaign     ${env.PLAYER_ORIGIN ?? 'https://vtt.kunlab.cc'}`);
