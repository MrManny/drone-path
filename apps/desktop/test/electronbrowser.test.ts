import { describe, expect, it, vi } from 'vitest';

import {
  createElectronRenderBrowser,
  type ElectronNativeImage,
  type ElectronRenderWindow,
} from '../src/electronbrowser.js';

function makeImage(size: { width: number; height: number }): ElectronNativeImage {
  const image: ElectronNativeImage = {
    getSize: () => size,
    resize: vi.fn((next) => makeImage(next)),
    toPNG: vi.fn(() => Buffer.from(`png:${size.width}x${size.height}`)),
    toJPEG: vi.fn((quality) => Buffer.from(`jpeg:${size.width}x${size.height}:q${quality}`)),
  };
  return image;
}

describe('createElectronRenderBrowser', () => {
  it('waits for Electron ready, drives offscreen windows, resizes HiDPI captures, and cleans up', async () => {
    const order: string[] = [];
    let readyChecks = 0;
    const executed: string[] = [];
    const createdWindows: ElectronRenderWindow[] = [];

    const browser = await createElectronRenderBrowser({
      whenReady: async () => {
        order.push('whenReady');
      },
      createWindow: ({ width, height }) => {
        order.push(`createWindow:${width}x${height}`);
        let destroyed = false;
        const win: ElectronRenderWindow = {
          loadURL: vi.fn(async (url: string) => {
            order.push(`loadURL:${url}`);
          }),
          isDestroyed: () => destroyed,
          destroy: vi.fn(() => {
            destroyed = true;
          }),
          webContents: {
            setZoomFactor: vi.fn(),
            executeJavaScript: vi.fn(async (code: string) => {
              executed.push(code);
              if (code.includes('window.__READY === true')) {
                readyChecks += 1;
                return readyChecks >= 2;
              }
              return undefined;
            }),
            capturePage: vi.fn(async () => makeImage({ width: width * 2, height: height * 2 })),
          },
        };
        createdWindows.push(win);
        return win;
      },
    });

    const page = await browser.newPage({
      viewport: { width: 640, height: 360 },
      deviceScaleFactor: 1,
    });
    await page.goto('http://127.0.0.1:4321/', { waitUntil: 'domcontentloaded', timeout: 5000 });
    await page.waitForFunction('window.__READY === true', null, { timeout: 5000 });
    await page.evaluate(async (n: number) => {
      void n;
    }, 7);

    const png = await page.screenshot({ type: 'png', timeout: 5000 });
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 82, timeout: 5000 });

    expect(order).toEqual(['whenReady', 'createWindow:640x360', 'loadURL:http://127.0.0.1:4321/']);
    expect(createdWindows[0].webContents.setZoomFactor).toHaveBeenCalledWith(1);
    expect(executed.some((code) => code.includes('(7)'))).toBe(true);
    expect(png.toString()).toBe('png:640x360');
    expect(jpeg.toString()).toBe('jpeg:640x360:q82');

    await page.close();
    expect(createdWindows[0].destroy).toHaveBeenCalledTimes(1);

    const dangling = await browser.newPage({
      viewport: { width: 320, height: 180 },
      deviceScaleFactor: 1,
    });
    void dangling;
    await browser.close();
    expect(createdWindows[1].destroy).toHaveBeenCalledTimes(1);
  });
});
