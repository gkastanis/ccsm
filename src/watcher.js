import { EventEmitter } from 'node:events';
import { open, stat } from 'node:fs/promises';
import chokidar from 'chokidar';

/**
 * Tail a JSONL file, emitting complete lines as they are appended.
 *
 * Events:
 *   'line'      — complete JSON line string
 *   'error'     — error object
 *   'truncated' — file was truncated (offset reset)
 */
export class Watcher extends EventEmitter {
  #filePath;
  #offset = 0;
  #buffer = '';
  #watcher = null;
  #fd = null;
  #fromStart;

  constructor(filePath, { fromStart = false } = {}) {
    super();
    this.#filePath = filePath;
    this.#fromStart = fromStart;
  }

  async start() {
    try {
      const s = await stat(this.#filePath);
      this.#offset = this.#fromStart ? 0 : s.size;

      this.#watcher = chokidar.watch(this.#filePath, {
        persistent: true,
        usePolling: false,
        awaitWriteFinish: false,
      });

      this.#watcher.on('change', () => this.#read());
      this.#watcher.on('error', (err) => this.emit('error', err));

      // If reading from start, do initial read.
      if (this.#fromStart) {
        await this.#read();
      }
    } catch (err) {
      this.emit('error', err);
    }
  }

  async stop() {
    if (this.#watcher) {
      await this.#watcher.close();
      this.#watcher = null;
    }
  }

  async #read() {
    let fh;
    try {
      const s = await stat(this.#filePath);

      // Detect truncation.
      if (s.size < this.#offset) {
        this.#offset = 0;
        this.#buffer = '';
        this.emit('truncated');
      }

      if (s.size === this.#offset) return;

      const bytesToRead = s.size - this.#offset;
      const buf = Buffer.alloc(bytesToRead);
      fh = await open(this.#filePath, 'r');
      await fh.read(buf, 0, bytesToRead, this.#offset);
      this.#offset = s.size;

      const chunk = buf.toString('utf-8');
      this.#buffer += chunk;

      // Emit complete lines.
      const lines = this.#buffer.split('\n');
      // Last element is incomplete (or empty if chunk ended with \n).
      this.#buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (line.trim()) {
          this.emit('line', line);
        }
      }
    } catch (err) {
      this.emit('error', err);
    } finally {
      if (fh) await fh.close();
    }
  }
}
