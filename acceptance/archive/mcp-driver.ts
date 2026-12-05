import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

import { CLI_ENTRY } from './driver.js';
import type { ArchiveCliLaunch } from './driver.js';

const PROTOCOL_VERSION = '2025-06-18';
const REPLY_TIMEOUT_MS = 15_000;

interface JsonRpcError {
  code: number;
  message: string;
}

interface JsonRpcReply {
  id?: number | string | null;
  result?: unknown;
  error?: JsonRpcError;
}

interface ToolCallResult {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface McpToolOutcome {
  isError: boolean;
  text: string;
  structured: Record<string, unknown> | null;
}

interface PendingReply {
  resolve: (reply: JsonRpcReply) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/** Drives the built `drone-path mcp` server over newline-delimited JSON-RPC on stdio. */
export class ArchiveMcpClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingReply>();
  private readonly exited: Promise<number | null>;
  private nextId = 1;
  private stdoutBuffer = '';
  private stderrText = '';

  private constructor(launch: ArchiveCliLaunch) {
    this.child = spawn(
      process.execPath,
      [CLI_ENTRY, 'mcp', '--archive-db', launch.dbPath, '--allow-root', launch.recordingsDir],
      { cwd: launch.recordingsDir, env: launch.env, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    this.child.stderr.on('data', (chunk: string) => {
      this.stderrText += chunk;
    });
    this.exited = new Promise((resolve) => {
      this.child.on('close', (code) => {
        this.rejectPending(new Error(`mcp server exited with code ${code}: ${this.stderrText.trim()}`));
        resolve(code);
      });
    });
    this.child.on('error', (error) => {
      this.rejectPending(new Error(`failed to run mcp server: ${error.message}`, { cause: error }));
    });
  }

  static async start(launch: ArchiveCliLaunch): Promise<ArchiveMcpClient> {
    const client = new ArchiveMcpClient(launch);
    await client.initialize();
    return client;
  }

  get stderr(): string {
    return this.stderrText;
  }

  async listToolNames(): Promise<string[]> {
    const result = (await this.request('tools/list')) as { tools?: Array<{ name: string }> };
    return (result.tools ?? []).map((tool) => tool.name);
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolOutcome> {
    const result = (await this.request('tools/call', { name, arguments: args })) as ToolCallResult;
    const text = result.content?.find((item) => item.type === 'text')?.text ?? '';
    return {
      isError: result.isError === true,
      text,
      structured: result.structuredContent ?? null,
    };
  }

  async close(): Promise<void> {
    if (this.child.exitCode === null && this.child.signalCode === null) {
      this.child.stdin.end();
    }
    const timer = setTimeout(() => this.child.kill(), REPLY_TIMEOUT_MS);
    try {
      await this.exited;
    } finally {
      clearTimeout(timer);
    }
  }

  private async initialize(): Promise<void> {
    await this.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'drone-path-acceptance', version: '1.0.0' },
    });
    this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  private request(method: string, params?: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    const reply = new Promise<JsonRpcReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timed out waiting for mcp reply to ${method}: ${this.stderrText.trim()}`));
      }, REPLY_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
    });
    this.send({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) });
    return reply.then((message) => {
      if (message.error) {
        throw new Error(`mcp ${method} failed (${message.error.code}): ${message.error.message}`);
      }
      return message.result;
    });
  }

  private send(message: Record<string, unknown>): void {
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private onStdout(chunk: string): void {
    this.stdoutBuffer += chunk;
    for (let idx = this.stdoutBuffer.indexOf('\n'); idx !== -1; idx = this.stdoutBuffer.indexOf('\n')) {
      const line = this.stdoutBuffer.slice(0, idx).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(idx + 1);
      if (line !== '') this.onMessage(line);
    }
  }

  private onMessage(line: string): void {
    let message: JsonRpcReply;
    try {
      message = JSON.parse(line) as JsonRpcReply;
    } catch (cause) {
      this.rejectPending(new Error(`mcp server wrote non-JSON to stdout: ${line}`, { cause }));
      return;
    }
    if (typeof message.id !== 'number') return;
    const waiter = this.pending.get(message.id);
    if (!waiter) return;
    this.pending.delete(message.id);
    clearTimeout(waiter.timer);
    waiter.resolve(message);
  }

  private rejectPending(error: Error): void {
    for (const waiter of this.pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.pending.clear();
  }
}
