import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import type { ChildProcess } from 'node:child_process';

export const FRONTEND_ORIGIN = 'http://127.0.0.1:4173';
export const HEALTH_URL = 'http://127.0.0.1:8000/health';

// Reject occupied ports rather than testing or stopping a service we do not own.
async function assertPortAvailable() {
  await new Promise<void>((resolve, reject) => {
    const listener = createServer();
    listener.once('error', reject);
    listener.listen(8000, '127.0.0.1', () => listener.close((error) => {
      if (error) reject(error);
      else resolve();
    }));
  });
}

function waitForClose(closed: Promise<void>, milliseconds: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { resolve(false); }, milliseconds);
    void closed.then(() => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

function isRunning(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

export class BackendProcess {
  private child?: ChildProcess;
  private closed?: Promise<void>;

  async start() {
    if (this.child) throw new Error('Backend test process already started');
    await assertPortAvailable();

    const backend = resolve(import.meta.dirname, '../../backend');
    const python = resolve(backend, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
    // Run the locked environment directly: no installer, reloader, wrapper or extra workers.
    const child = spawn(python, ['-m', 'uvicorn', 'app.main:create_app', '--factory', '--host', '127.0.0.1', '--port', '8000'], {
      cwd: backend,
      env: {
        SYSTEMROOT: process.env.SYSTEMROOT,
        PYTHONUTF8: '1',
        PYTHONNOUSERSITE: '1',
        PYTHONUNBUFFERED: '1',
        AGENT_OFFICE_ALLOWED_ORIGINS: FRONTEND_ORIGIN,
        AGENT_OFFICE_EXPOSE_DOCS: 'false',
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    this.child = child;
    let spawnError: Error | undefined;
    child.once('error', (error) => { spawnError = error; });
    this.closed = new Promise((resolve) => { child.once('close', () => { resolve(); }); });

    // Bounded startup poll; never treat a stale/unrelated process as healthy.
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (!isRunning(child)) throw new Error('Backend test process exited before startup');
      try {
        const response = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(500) });
        await response.arrayBuffer();
        if (response.status === 200 && isRunning(child)) return;
      } catch {
        // The process may still be starting; retry only during the startup window.
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Backend test process did not start within 10 seconds');
  }

  async stop() {
    const child = this.child;
    const closed = this.closed;
    if (!child || !closed) return;
    // Only signal our direct child, not a port, PID search, shell group or other service.
    if (isRunning(child)) child.kill('SIGTERM');
    if (!await waitForClose(closed, 3000)) {
      if (isRunning(child)) child.kill('SIGKILL');
      if (!await waitForClose(closed, 2000)) throw new Error('Backend test process did not exit');
    }
    this.child = undefined;
    this.closed = undefined;
  }
}
