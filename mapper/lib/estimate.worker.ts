import { estimate } from "./estimate";
// Off the main thread, so the map stays smooth on a phone.
self.onmessage = (e: MessageEvent<Parameters<typeof estimate>[0]>) => self.postMessage(estimate(e.data));
