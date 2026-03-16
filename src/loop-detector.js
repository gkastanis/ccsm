/**
 * Detects write→error→write→error→write loops per file.
 *
 * Pattern required: at least `threshold` writes with alternating errors
 * between them (write, error, write, error, write).
 */
export class LoopDetector {
  /** @type {Map<string, Array<'write'|'error'>>} */
  #history = new Map();

  #threshold;

  /**
   * @param {number} [threshold=3] Minimum write count to trigger loop detection.
   */
  constructor(threshold = 3) {
    this.#threshold = threshold;
  }

  /**
   * Record a write or error event for a file.
   * @param {{ filePath: string, isWrite: boolean, isError: boolean }} entry
   */
  push(entry) {
    const { filePath, isWrite, isError } = entry;
    if (!filePath || (!isWrite && !isError)) return;

    if (!this.#history.has(filePath)) {
      this.#history.set(filePath, []);
    }

    const seq = this.#history.get(filePath);

    if (isWrite) {
      // A write after a successful write (no intervening error) resets the sequence.
      if (seq.length > 0 && seq[seq.length - 1] === "write") {
        seq.length = 0;
      }
      seq.push("write");
    } else if (isError) {
      // Only record error if it follows a write.
      if (seq.length > 0 && seq[seq.length - 1] === "write") {
        seq.push("error");
      }
    }

    // Trim to keep memory bounded: keep last (threshold * 2 - 1) entries.
    const maxLen = this.#threshold * 2 - 1;
    if (seq.length > maxLen) {
      seq.splice(0, seq.length - maxLen);
    }
  }

  /**
   * @returns {string[]} File paths currently in a write→error loop.
   */
  getLoopingFiles() {
    const result = [];
    for (const [filePath, seq] of this.#history) {
      if (this.#isLooping(seq)) {
        result.push(filePath);
      }
    }
    return result;
  }

  /**
   * Clear tracking for a file (e.g. after a successful write with no error).
   * @param {string} filePath
   */
  reset(filePath) {
    this.#history.delete(filePath);
  }

  /**
   * Check if sequence matches write→error alternating with enough writes.
   * @param {Array<'write'|'error'>} seq
   * @returns {boolean}
   */
  #isLooping(seq) {
    // Need at least threshold writes + (threshold-1) errors.
    const minLen = this.#threshold * 2 - 1;
    if (seq.length < minLen) return false;

    // Check the last minLen entries form write,error,write,error,...,write.
    const tail = seq.slice(-minLen);
    for (let i = 0; i < tail.length; i++) {
      const expected = i % 2 === 0 ? "write" : "error";
      if (tail[i] !== expected) return false;
    }
    return true;
  }
}
