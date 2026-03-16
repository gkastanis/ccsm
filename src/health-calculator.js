/**
 * Health score calculator.
 *
 * Two-factor formula (no semantic docs):
 *   (avg(confidence) * 0.6 + driftFreeRate * 0.4) * 100
 *
 * Three-factor formula (with semantic docs):
 *   (avg(confidence) * 0.4 + semanticMatchRate * 0.3 + driftFreeRate * 0.3) * 100
 *
 * Fallback (no analysis cycles):
 *   (1 - eventErrorRate) * 100
 *
 * Uses the last `windowSize` analysis cycles.
 */

/**
 * Compute a 0–100 health score from recent analysis cycles.
 *
 * @param {Array<{ confidence: number, driftFree: boolean }>} cycles
 * @param {number} [windowSize=10] Max recent cycles to consider.
 * @param {number|null} [semanticMatchRate=null] Semantic match rate (0–1), or null to use two-factor formula.
 * @param {number|null} [eventErrorRate=null] Event error rate (0–1) as fallback when no analysis cycles.
 * @returns {number} Health score rounded to nearest integer.
 */
export function computeHealthScore(
  cycles,
  windowSize = 10,
  semanticMatchRate = null,
  eventErrorRate = null,
) {
  if (!cycles || cycles.length === 0) {
    // Fallback: derive health from event error rate.
    if (eventErrorRate != null) {
      return Math.round((1 - eventErrorRate) * 100);
    }
    return 0;
  }

  const window = cycles.slice(-windowSize);

  const avgConfidence =
    window.reduce((sum, c) => sum + c.confidence, 0) / window.length;

  const driftFreeCount = window.filter((c) => c.driftFree).length;
  const driftFreeRate = driftFreeCount / window.length;

  if (semanticMatchRate != null) {
    return Math.round(
      (avgConfidence * 0.4 + semanticMatchRate * 0.3 + driftFreeRate * 0.3) *
        100,
    );
  }

  return Math.round((avgConfidence * 0.6 + driftFreeRate * 0.4) * 100);
}
