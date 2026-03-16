import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Batcher } from '../src/batcher.js';

describe('Batcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('flushes when event count threshold is reached', () => {
    const batcher = new Batcher({ batchEventCount: 3, batchTimeSec: 60 });
    const batches = [];
    batcher.on('batch', (b) => batches.push(b));
    batcher.start();

    batcher.push({ id: 1 });
    batcher.push({ id: 2 });
    expect(batches).toHaveLength(0);

    batcher.push({ id: 3 });
    expect(batches).toHaveLength(1);
    expect(batches[0].events).toHaveLength(3);
    expect(batches[0].sequence).toBe(1);

    batcher.stop();
  });

  it('flushes on timer interval', () => {
    const batcher = new Batcher({ batchEventCount: 100, batchTimeSec: 5 });
    const batches = [];
    batcher.on('batch', (b) => batches.push(b));
    batcher.start();

    batcher.push({ id: 1 });
    batcher.push({ id: 2 });

    vi.advanceTimersByTime(5000);
    expect(batches).toHaveLength(1);
    expect(batches[0].events).toHaveLength(2);

    batcher.stop();
  });

  it('does not flush empty queue on timer', () => {
    const batcher = new Batcher({ batchEventCount: 100, batchTimeSec: 5 });
    const batches = [];
    batcher.on('batch', (b) => batches.push(b));
    batcher.start();

    vi.advanceTimersByTime(5000);
    expect(batches).toHaveLength(0);

    batcher.stop();
  });

  it('increments sequence numbers across flushes', () => {
    const batcher = new Batcher({ batchEventCount: 1, batchTimeSec: 60 });
    const batches = [];
    batcher.on('batch', (b) => batches.push(b));
    batcher.start();

    batcher.push({ id: 1 });
    batcher.push({ id: 2 });
    batcher.push({ id: 3 });

    expect(batches).toHaveLength(3);
    expect(batches[0].sequence).toBe(1);
    expect(batches[1].sequence).toBe(2);
    expect(batches[2].sequence).toBe(3);

    batcher.stop();
  });

  it('resets timer after count-triggered flush to avoid double-fire', () => {
    const batcher = new Batcher({ batchEventCount: 2, batchTimeSec: 5 });
    const batches = [];
    batcher.on('batch', (b) => batches.push(b));
    batcher.start();

    // Advance 4 seconds, then trigger count flush.
    vi.advanceTimersByTime(4000);
    batcher.push({ id: 1 });
    batcher.push({ id: 2 });
    expect(batches).toHaveLength(1);

    // Original timer would fire at 5s (1s from now), but should be reset.
    vi.advanceTimersByTime(1000);
    expect(batches).toHaveLength(1);

    batcher.stop();
  });

  it('flushes remaining events on stop', () => {
    const batcher = new Batcher({ batchEventCount: 100, batchTimeSec: 60 });
    const batches = [];
    batcher.on('batch', (b) => batches.push(b));
    batcher.start();

    batcher.push({ id: 1 });
    batcher.push({ id: 2 });
    batcher.stop();

    expect(batches).toHaveLength(1);
    expect(batches[0].events).toHaveLength(2);
  });

  it('batch includes timestamp as ISO string', () => {
    const batcher = new Batcher({ batchEventCount: 1, batchTimeSec: 60 });
    const batches = [];
    batcher.on('batch', (b) => batches.push(b));
    batcher.start();

    batcher.push({ id: 1 });
    expect(batches[0].timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    batcher.stop();
  });

  it('pending reflects current queue length', () => {
    const batcher = new Batcher({ batchEventCount: 10, batchTimeSec: 60 });
    expect(batcher.pending).toBe(0);

    batcher.push({ id: 1 });
    batcher.push({ id: 2 });
    expect(batcher.pending).toBe(2);

    batcher.flush();
    expect(batcher.pending).toBe(0);
  });
});
