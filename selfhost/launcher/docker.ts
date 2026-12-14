import { UserError, log, run } from './system.ts';
import { readRelayStatus, type RelayStatus } from './relayStatus.ts';

const PREFIX = 'atlas-campaign-';
const DOWNLOAD = Deno.build.os === 'windows' ? 'https://docs.docker.com/desktop/setup/install/windows-install/' : 'https://docs.docker.com/engine/install/';

/**
 * What to do when Docker is installed but its engine does not answer. On Linux the engine is either
 * Docker Engine, a system service, or Docker Desktop, which runs per user under the `desktop-linux`
 * context and which `systemctl start docker` does not start.
 */
export function dockerDownAdvice(os: string, context: string, stderr: string): string {
  if (os === 'windows') return 'Docker Desktop n\'est pas démarré. Ouvre Docker Desktop, attends qu\'il indique « Engine running », puis réessaie.';
  if (/permission denied/i.test(stderr)) {
    return 'Ton utilisateur n\'a pas le droit d\'utiliser Docker. Ajoute-le au groupe docker (sudo usermod -aG docker $USER), ferme ta session et rouvre-la, puis réessaie.';
  }
  if (context === 'desktop-linux' || stderr.includes('.docker/desktop')) {
    return 'Docker Desktop n\'est pas démarré. Ouvre Docker Desktop (ou tape : systemctl --user start docker-desktop), attends qu\'il indique « Engine running », puis réessaie.';
  }
  return 'Le service Docker ne répond pas. Démarre-le (sudo systemctl start docker), puis réessaie. Si tu as installé Docker Desktop, ouvre plutôt Docker Desktop.';
}

/** Docker answers: installed, and its engine running. Each failure says what to do. */
export async function checkDocker(): Promise<void> {
  const version = await run('docker', ['--version']);
  if (version.code === -1) throw new UserError(`Docker n'est pas installé. Installe-le depuis ${DOWNLOAD}, puis relance Atlas.`);
  const engine = await run('docker', ['info', '--format', '{{.ServerVersion}}']);
  if (engine.code !== 0) {
    await log(`docker info: ${engine.stderr.slice(0, 300)}`);
    const context = await run('docker', ['context', 'show']);
    throw new UserError(dockerDownAdvice(Deno.build.os, context.stdout.trim(), engine.stderr));
  }
}

/** Fetches the newest `image`; without internet, an image already here is used. */
export async function pullImage(image: string): Promise<void> {
  const pulled = await run('docker', ['pull', '--quiet', image]);
  if (pulled.code === 0) return;
  await log(`docker pull: ${pulled.stderr.slice(0, 300)}`);
  const present = await run('docker', ['image', 'inspect', image]);
  if (present.code !== 0) throw new UserError('Impossible de télécharger l\'image Atlas. Vérifie ta connexion internet.');
}

/** Where the image keeps the plugins the launcher copies into the vault. */
export const IMAGE_PLUGINS = { atlas: '/opt/atlas/plugin', statblocks: '/opt/atlas/statblocks' } as const;

/**
 * Copies `image`'s plugin builds into folders of `targets` (by `IMAGE_PLUGINS` key). One the image
 * does not hold (an older image without Fantasy Statblocks) is left out of the result.
 */
export async function extractPlugins(image: string, targets: Partial<Record<keyof typeof IMAGE_PLUGINS, string>>): Promise<Set<keyof typeof IMAGE_PLUGINS>> {
  const name = `atlas-plugin-copy-${Date.now()}`;
  const created = await run('docker', ['create', '--name', name, image]);
  if (created.code !== 0) throw new UserError('Impossible de préparer le plugin depuis l\'image Atlas.');
  const copied = new Set<keyof typeof IMAGE_PLUGINS>();
  try {
    for (const [key, target] of Object.entries(targets) as [keyof typeof IMAGE_PLUGINS, string][]) {
      if ((await run('docker', ['cp', `${name}:${IMAGE_PLUGINS[key]}/.`, target])).code === 0) copied.add(key);
    }
  } finally {
    await run('docker', ['rm', '-f', name]);
  }
  if (!copied.has('atlas') && targets.atlas !== undefined) throw new UserError('Impossible de copier le plugin depuis l\'image Atlas.');
  return copied;
}

/** The campaign running on this machine now, or null. The plugin talks to one relay at a time (port 8787). */
export async function runningCampaign(): Promise<string | null> {
  const listed = await run('docker', ['ps', '--filter', `name=^${PREFIX}`, '--format', '{{.Names}}']);
  const first = listed.stdout.split('\n').map((line) => line.trim()).find((line) => line.startsWith(PREFIX));
  return first === undefined ? null : first.slice(PREFIX.length);
}

/** Whether something else on this machine holds the GM side's port. */
export async function portTaken(): Promise<boolean> {
  try {
    const listener = Deno.listen({ hostname: '127.0.0.1', port: 8787 });
    listener.close();
    return false;
  } catch {
    return true;
  }
}

/**
 * Starts a campaign from `image`: the GM side on this machine's loopback only, the tables in the campaign's own
 * volume, the tunnel token passed by name (`-e TUNNEL_TOKEN`), so it never stands in Docker's arguments.
 */
export async function startCampaign(name: string, image: string, origin: string, tunnelToken: string): Promise<void> {
  const env = { ...Deno.env.toObject(), TUNNEL_TOKEN: tunnelToken };
  const started = await run('docker', [
    'run', '-d', '--rm', '--init', '--name', `${PREFIX}${name}`,
    '-p', '127.0.0.1:8787:8787', '-v', `atlas-${name}:/data`,
    '-e', `PLAYER_ORIGIN=${origin}`, '-e', 'TUNNEL_TOKEN', image,
  ], { env });
  if (started.code !== 0) {
    await log(`docker run: ${started.stderr.slice(0, 500)}`);
    throw new UserError('La campagne n\'a pas pu démarrer. Le détail est dans le journal Atlas.');
  }
}

/** Waits for the relay to answer on this machine, and checks the container is still there. */
export async function waitForRelay(name: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      // Each try is short: while the container starts, Docker's port forwarder may take the
      // connection and never answer, and a fetch without a limit would wait forever.
      const response = await fetch('http://127.0.0.1:8787/api/me', { signal: AbortSignal.timeout(2_000) });
      await response.body?.cancel();
      // The tunnel connects after the relay answers; one Cloudflare refuses stops the container within seconds.
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      if ((await runningCampaign()) === name) return;
      break;
    } catch {
      if ((await runningCampaign()) !== name) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  const logs = await run('docker', ['logs', `${PREFIX}${name}`]);
  await log(`relay did not answer: ${logs.stdout.slice(-500)} ${logs.stderr.slice(-500)}`);
  throw new UserError('La campagne s\'est arrêtée au démarrage. Le détail est dans le journal Atlas.');
}

/** The running campaign's relay as it describes itself on this machine; null when it does not answer. */
export async function relayStatus(): Promise<RelayStatus | null> {
  try {
    const response = await fetch('http://127.0.0.1:8787/api/status', { signal: AbortSignal.timeout(2_000) });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return readRelayStatus(await response.json());
  } catch {
    return null;
  }
}

/** Whether this machine keeps the campaign's tables (the Docker volume `atlas-<name>`). */
export async function hasTables(name: string): Promise<boolean> {
  return (await run('docker', ['volume', 'inspect', `atlas-${name}`])).code === 0;
}

export async function stopCampaign(name: string): Promise<void> {
  await run('docker', ['stop', `${PREFIX}${name}`]);
}
