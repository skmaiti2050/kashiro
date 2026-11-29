import type { XlitModel } from '@/engine/xlit/transliterate';
import { appXlitWorker } from '../xlit/appXlitWorker';
import { createWorkerXlitModel } from '../xlit/workerXlitModel';
import type * as desktop from '../platform/xlitModel';

/** vite.config.ts copies resources/xlit here, under the site's base path. */
const XLIT_DIR = 'xlit/';

async function fetchXlitFile(name: string): Promise<Uint8Array> {
  const response = await fetch(`${import.meta.env.BASE_URL}${XLIT_DIR}${name}`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

let loading: Promise<XlitModel> | undefined;

/** The IndicXlit model from Kashiro's own site (Convert to Hindi), loaded into a Worker on first use and kept. */
export const loadXlitModel: typeof desktop.loadXlitModel = () => {
  loading ??= createWorkerXlitModel(fetchXlitFile, appXlitWorker);
  // A failed load is not kept, so the next use tries again.
  loading.catch(() => (loading = undefined));
  return loading;
};
