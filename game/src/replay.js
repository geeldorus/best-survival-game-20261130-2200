// The replay: every tick's input is recorded while you play (movement, aim, the
// action flags and the UI events — craft, use, eat, place), so the whole run can be
// played back from its seed with the same inputs. The world is deterministic, so a
// replay shows exactly what happened, including the moment it ended.

/** A recorder: one entry per tick, kept small on purpose. */
export function createReplayRecorder() {
  const log = [];
  return {
    get length() { return log.length; },
    record(tickInput) {
      // Exact values, no rounding: the replay must reproduce the run bit for bit.
      log.push({
        mx: tickInput.mx,
        my: tickInput.my,
        sprint: !!tickInput.sprint,
        aimX: tickInput.aimX,
        aimY: tickInput.aimY,
        actions: tickInput.actions || 0,
        ui: (tickInput.ui || []).map((e) => ({ ...e })),
      });
    },
    at(tick) { return log[tick] || null; },
    get log() { return log; },
    seconds() { return log.length / 60; },
  };
}

/** A playback cursor over a recorded log. */
export function createReplayPlayer(log) {
  let tick = 0;
  return {
    get tick() { return tick; },
    get done() { return tick >= log.length; },
    next() {
      if (tick >= log.length) return null;
      return log[tick++];
    },
    get total() { return log.length; },
  };
}
