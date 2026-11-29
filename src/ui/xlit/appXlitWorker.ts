import type { XlitWorkerLike } from './workerXlitModel';

/** A new Worker running IndicXlit (xlitWorker.ts); both platforms start theirs here so Vite sees one Worker entry. */
export const appXlitWorker = (): XlitWorkerLike =>
  new Worker(new URL('./xlitWorker.ts', import.meta.url), { type: 'module' }) as unknown as XlitWorkerLike;
