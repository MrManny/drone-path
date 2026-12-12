import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools, type FfmpegToolOverrides, type FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';

/**
 * Runs a long-running subcommand that Ctrl+C cancels: SIGINT aborts the signal
 * with `canceledMessage`, and the abort reason replaces whatever error the
 * interrupted work threw.
 */
export async function withInterrupt<T>(
  canceledMessage: string,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const interrupt = () => controller.abort(new Error(canceledMessage));
  process.on('SIGINT', interrupt);
  try {
    return await run(controller.signal);
  } catch (error) {
    controller.signal.throwIfAborted();
    throw error;
  } finally {
    process.off('SIGINT', interrupt);
  }
}

export async function requiredTools(overrides: FfmpegToolOverrides, signal: AbortSignal): Promise<FfmpegToolPaths> {
  const tools = resolveFfmpegTools(overrides);
  await requireFfmpegTools(tools, signal);
  return tools;
}
