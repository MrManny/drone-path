// Loads Node's lazy `performance` global before the app starts. Playwright reads
// it over the inspector, which can interrupt Node while it is still loading
// `perf_hooks` for fetch. That read caches `undefined` for the whole process, so
// fetch and every app:// request fail. Loading through the global's own getter
// is safe: it overwrites whatever an interrupting read cached.
void globalThis.performance;

export {};
