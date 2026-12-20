import type { RenderBrowser, RenderPage } from 'drone-path-engine/render';

export interface ElectronNativeImage {
  getSize(): { width: number; height: number };
  resize(options: { width: number; height: number }): ElectronNativeImage;
  toPNG(): Buffer;
  toJPEG(quality: number): Buffer;
}

export interface ElectronRenderWebContents {
  setZoomFactor(factor: number): void;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  capturePage(): Promise<ElectronNativeImage>;
}

export interface ElectronRenderWindow {
  loadURL(url: string): Promise<void>;
  isDestroyed(): boolean;
  destroy(): void;
  readonly webContents: ElectronRenderWebContents;
}

export interface ElectronRenderDeps {
  whenReady(): Promise<void>;
  createWindow(options: { width: number; height: number }): ElectronRenderWindow;
}

const POLL_INTERVAL_MS = 25;

async function waitForExpression(
  webContents: ElectronRenderWebContents,
  expression: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const ready = await webContents.executeJavaScript(`Boolean(${expression})`);
    if (ready) return;
    if (Date.now() >= deadline) {
      throw new Error(`timed out after ${timeoutMs}ms waiting for ${expression}`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

/**
 * Adapts Electron's bundled Chromium (offscreen hidden BrowserWindows) to the
 * minimal `RenderBrowser` interface consumed by `drone-path-engine/render`, so
 * packaged Desktop `--mcp` overlay renders work even when system Chrome/Edge
 * and Playwright browsers are not installed.
 */
export async function createElectronRenderBrowser(
  deps: ElectronRenderDeps,
): Promise<RenderBrowser> {
  await deps.whenReady();
  const windows = new Set<ElectronRenderWindow>();

  return {
    async newPage({ viewport }): Promise<RenderPage> {
      const win = deps.createWindow({ width: viewport.width, height: viewport.height });
      windows.add(win);
      win.webContents.setZoomFactor(1);

      const close = async (): Promise<void> => {
        windows.delete(win);
        if (!win.isDestroyed()) win.destroy();
      };

      return {
        async goto(url): Promise<void> {
          await win.loadURL(url);
        },
        async waitForFunction(fn, _arg, { timeout }): Promise<void> {
          await waitForExpression(win.webContents, fn, timeout);
        },
        async evaluate<Arg>(fn: (arg: Arg) => Promise<void>, arg: Arg): Promise<unknown> {
          return win.webContents.executeJavaScript(`(${fn.toString()})(${JSON.stringify(arg)})`);
        },
        async screenshot(options): Promise<Buffer> {
          let image = await win.webContents.capturePage();
          const size = image.getSize();
          if (size.width !== viewport.width || size.height !== viewport.height) {
            image = image.resize({ width: viewport.width, height: viewport.height });
          }
          if (options.type === 'jpeg') {
            return image.toJPEG(options.quality ?? 90);
          }
          return image.toPNG();
        },
        close,
      };
    },
    async close(): Promise<void> {
      for (const win of [...windows]) {
        windows.delete(win);
        if (!win.isDestroyed()) win.destroy();
      }
    },
  };
}
