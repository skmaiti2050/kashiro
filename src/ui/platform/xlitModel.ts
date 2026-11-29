import { resolveResource } from '@tauri-apps/api/path';
import { readFile } from '@tauri-apps/plugin-fs';
import type { XlitModel } from '@/engine/xlit/transliterate';
import { appXlitWorker } from '../xlit/appXlitWorker';
import { createWorkerXlitModel } from '../xlit/workerXlitModel';

/** Where tauri.conf.json's bundle.resources puts resources/xlit; the capability lets the app read these files. */
const XLIT_RESOURCE_DIR = 'xlit/';

let loading: Promise<XlitModel> | undefined;

/** The bundled IndicXlit model (Convert to Hindi), loaded into a Worker on first use and kept. */
export function loadXlitModel(): Promise<XlitModel> {
  loading ??= createWorkerXlitModel(async (name) => readFile(await resolveResource(XLIT_RESOURCE_DIR + name)), appXlitWorker);
  // A failed load is not kept, so the next use tries again.
  loading.catch(() => (loading = undefined));
  return loading;
}
