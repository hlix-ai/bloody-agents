import mod from "./worker.wasm";
import { RunDurableObject, createWorkerApp } from "./runtime.mjs";

export { RunDurableObject };
export default createWorkerApp(mod);
