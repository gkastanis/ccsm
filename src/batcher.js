import { EventEmitter } from 'node:events';

/**
 * Accumulates events and flushes when either a time interval
 * or event count threshold is reached.
 *
 * Emits:
 *   'batch' — { events, sequence, timestamp }
 */
export class Batcher extends EventEmitter {
  #queue = [];
  #timer = null;
  #sequence = 0;
  #batchTimeSec;
  #batchEventCount;

  constructor({ batchTimeSec = 15, batchEventCount = 5 } = {}) {
    super();
    this.#batchTimeSec = batchTimeSec;
    this.#batchEventCount = batchEventCount;
  }

  /** Add an event to the queue. Triggers count-based flush if threshold met. */
  push(event) {
    this.#queue.push(event);
    if (this.#queue.length >= this.#batchEventCount) {
      this.flush();
    }
  }

  /** Start the time-based flush interval. */
  start() {
    if (this.#timer) return;
    this.#timer = setInterval(() => {
      if (this.#queue.length > 0) {
        this.flush();
      }
    }, this.#batchTimeSec * 1000);
  }

  /** Stop the timer and flush remaining events. */
  stop() {
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
    if (this.#queue.length > 0) {
      this.flush();
    }
  }

  /** Drain the queue and emit a batch. Resets the timer to avoid double-fire. */
  flush() {
    if (this.#queue.length === 0) return;

    const events = [...this.#queue];
    this.#queue = [];
    this.#sequence++;

    // Reset timer to avoid double-fire after count-triggered flush.
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = setInterval(() => {
        if (this.#queue.length > 0) {
          this.flush();
        }
      }, this.#batchTimeSec * 1000);
    }

    this.emit('batch', {
      events,
      sequence: this.#sequence,
      timestamp: new Date().toISOString(),
    });
  }

  /** Current queue length (for testing/debugging). */
  get pending() {
    return this.#queue.length;
  }
}
