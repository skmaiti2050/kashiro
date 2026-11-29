import { serveXlit } from './serveXlit';

// IndicXlit runs in a Worker so a beam search (tens of decoder runs) never blocks the page. workerXlitModel.ts is the page side.
const handle = serveXlit();

self.onmessage = async (event: MessageEvent) => {
  self.postMessage(await handle(event.data));
};
