import { useEffect, useState, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import { DropdownMenuItem } from '../../../src/app/packages/components/primitives/DropdownMenuItem.tsx';
import type { CacheUsage } from './assetCache.ts';
import { TEXT } from './text.ts';

/** What the page's storage section asks of the asset cache. */
export interface CacheHost {
  usage(): Promise<CacheUsage>;
  clear(): Promise<void>;
  subscribe(listener: () => void): () => void;
}

const MEGABYTE = 1024 * 1024;
const megabytes = (bytes: number): string => (bytes / MEGABYTE).toLocaleString('fr-FR', { maximumFractionDigits: bytes < 10 * MEGABYTE ? 1 : 0 });

/**
 * The page's asset cache in the device's menu (#66): what it holds of its budget, and a way to empty it
 * without the browser's tools. Read again whenever the cache changes while the menu is open.
 */
export function CacheSection({ cache }: { readonly cache: CacheHost }): ReactElement {
  const [usage, setUsage] = useState<CacheUsage | null>(null);
  useEffect(() => {
    let live = true;
    const read = (): void => void cache.usage().then((next) => live && setUsage(next));
    read();
    const stop = cache.subscribe(read);
    return () => {
      live = false;
      stop();
    };
  }, [cache]);
  return (
    <div className="atlas-dropdown-section player-cache">
      <span className="atlas-dropdown-label">{TEXT.cache.heading}</span>
      <span className="atlas-dropdown-label player-cache-usage">
        {usage === null ? TEXT.cache.reading : TEXT.cache.usage(megabytes(usage.usedBytes), megabytes(usage.budgetBytes))}
      </span>
      <DropdownMenuItem icon={Trash2} label={TEXT.cache.clear} disabled={usage === null || usage.entries === 0} onClick={() => void cache.clear()} />
    </div>
  );
}
