import { afterEach, expect, it, vi } from 'vitest';

import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';

import { requiredTools, withInterrupt } from '../src/long-running.js';

vi.mock('drone-path-core/ffmpeg', { spy: true });
vi.mock('drone-path-core/ffmpeg-tools', { spy: true });

afterEach(() => vi.restoreAllMocks());

it('returns the result and removes its SIGINT listener', async () => {
  const before = process.listenerCount('SIGINT');
  await expect(withInterrupt('canceled', async () => 42)).resolves.toBe(42);
  expect(process.listenerCount('SIGINT')).toBe(before);
});

it('rethrows work errors when not interrupted', async () => {
  const failure = new Error('boom');
  await expect(withInterrupt('canceled', async () => { throw failure; })).rejects.toBe(failure);
});

it('rejects with the canceled message when SIGINT aborts the work', async () => {
  const before = process.listenerCount('SIGINT');
  const run = withInterrupt('work canceled', (signal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('child killed')));
    process.emit('SIGINT');
  }));
  await expect(run).rejects.toThrow('work canceled');
  expect(process.listenerCount('SIGINT')).toBe(before);
});

it('resolves overrides and verifies the tools with the signal', async () => {
  const tools = { ffmpeg: '/custom/ffmpeg', ffprobe: '/custom/ffprobe' };
  vi.mocked(resolveFfmpegTools).mockReturnValue(tools);
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  const signal = new AbortController().signal;

  await expect(requiredTools({ ffmpeg: '/custom/ffmpeg', ffprobe: null }, signal)).resolves.toBe(tools);
  expect(resolveFfmpegTools).toHaveBeenCalledWith({ ffmpeg: '/custom/ffmpeg', ffprobe: null });
  expect(requireFfmpegTools).toHaveBeenCalledWith(tools, signal);
});
