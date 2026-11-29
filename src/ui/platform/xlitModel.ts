import { resolveResource } from '@tauri-apps/api/path';
import { readFile } from '@tauri-apps/plugin-fs';
import type { XlitModel } from '@/engine/xlit/transliterate';
import type { MessageKey } from '../i18n/catalogues';
import { appXlitWorker } from '../xlit/appXlitWorker';
import { createWorkerXlitModel } from '../xlit/workerXlitModel';

/** Where tauri.conf.json's bundle.resources puts resources/xlit; the capability lets the app read these files. */
const XLIT_RESOURCE_DIR = 'xlit/';

/** The next step when the model cannot load: its files ship with the app. */
export const xlitLoadFailedNext: MessageKey = 'convert.modelErrorNext';

let loading: Promise<XlitModel> | undefined;

/** A failed load or a stopped Worker is not kept, so the next use starts afresh. */
const forget = () => (loading = undefined);

/** The bundled IndicXlit model (Convert to Hindi), loaded into a Worker on first use and kept. */
export function loadXlitModel(): Promise<XlitModel> {
  loading ??= createWorkerXlitModel(async (name) => readFile(await resolveResource(XLIT_RESOURCE_DIR + name)), appXlitWorker, forget);
  loading.catch(forget);
  return loading;
}
