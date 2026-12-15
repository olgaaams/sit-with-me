// WHEN to call the model. This is the brain of the cost/speed trade-off.
//
// Pure logic, no browser APIs: feed it what happened, it says whether to call the model.
//
// The model is asked in four situations:
//   1. "screen-changed"       the screen changed a lot AND then stopped moving (a new task).
//                             We wait for it to settle so we do not analyze a half-drawn screen.
//   2. "still Ns"             the screen has not changed for a while (thinking turning into stuck).
//                             Checked at 20s, 45s, then every 60s (see settings).
//   3. "repeated taps"        the child keeps tapping but nothing progresses (struggling).
//   4. question / manual      forced by the caller (the child asked, or the Test tab button).
// Two guards apply to 1-3: a minimum gap between calls and a calls-per-minute budget.

const NO_CALL = { call: false, reason: "" };

export function createTriggerPolicy(getSettings) {
  let s = blank();

  function blank() {
    return {
      screenId: 0, // goes up on every significant change; answers for old screens are stale
      lastChangeAt: null,
      lastChangeSeen: 0,
      settling: false,
      settleStartedAt: 0,
      checkpoint: 0, // how many "still" checks already fired for this screen
      taps: [],
      lastTapAt: null,
      lastBurstAt: 0,
      lastCallAt: 0,
      lastReason: "",
      callTimes: [],
    };
  }

  function reset() {
    s = blank();
  }

  function noteTap(now) {
    s.lastTapAt = now;
    s.taps.push(now);
    if (s.taps.length > 20) {
      s.taps.shift();
    }
  }

  // Call once per look at the screen. `changed` says whether it changed significantly.
  function step(changed, now) {
    const settings = getSettings();

    if (changed) {
      s.screenId += 1;
      s.lastChangeAt = now;
      s.lastChangeSeen = now;
      s.checkpoint = 0;
      s.taps = []; // the screen moved, so earlier taps were not wasted
      if (!s.settling) {
        s.settling = true;
        s.settleStartedAt = now;
      }
      if (now - s.settleStartedAt >= settings.settleMaxMs) {
        return fireSettled("screen-changed (still moving)", now);
      }
      return NO_CALL;
    }

    if (s.settling) {
      if (now - s.lastChangeSeen >= settings.settleMs) {
        return fireSettled("screen-changed", now);
      }
      return NO_CALL;
    }

    if (s.lastChangeAt === null) {
      return NO_CALL;
    }

    // Taps already reported in an earlier burst do not count again.
    const burstTaps = s.taps.filter((time) => time > s.lastBurstAt && now - time <= settings.burstWindowMs).length;
    if (burstTaps >= settings.burstTaps && now - s.lastBurstAt >= settings.burstCooldownMs) {
      const decision = tryFire("repeated taps, no progress", now);
      if (decision.call) {
        s.lastBurstAt = now;
      }
      return decision;
    }

    const stillSeconds = (now - s.lastChangeAt) / 1000;
    if (stillSeconds >= nextCheckpointSeconds(settings)) {
      const decision = tryFire(`still ${Math.round(stillSeconds)}s`, now);
      if (decision.call) {
        s.checkpoint += 1;
      }
      return decision;
    }

    return NO_CALL;
  }

  // For calls the caller forces (child question, Test tab button): always allowed, still counted.
  function recordForcedCall(reason, now) {
    record(reason, now);
  }

  function fireSettled(reason, now) {
    const decision = tryFire(reason, now);
    if (decision.call) {
      s.settling = false;
    }
    return decision;
  }

  function tryFire(reason, now) {
    const settings = getSettings();
    s.callTimes = s.callTimes.filter((time) => now - time < 60000);
    if (s.lastCallAt && now - s.lastCallAt < settings.minGapMs) {
      return NO_CALL;
    }
    if (s.callTimes.length >= settings.maxCallsPerMinute) {
      return NO_CALL;
    }
    record(reason, now);
    return { call: true, reason };
  }

  function record(reason, now) {
    s.lastCallAt = now;
    s.lastReason = reason;
    s.callTimes.push(now);
  }

  function nextCheckpointSeconds(settings) {
    const fixed = [settings.firstNudgeS, settings.secondNudgeS];
    if (s.checkpoint < fixed.length) {
      return fixed[s.checkpoint];
    }
    return fixed[fixed.length - 1] + (s.checkpoint - fixed.length + 1) * settings.repeatS;
  }

  // What the model is told about the child's behaviour.
  function context(now) {
    return {
      stillSeconds: s.lastChangeAt === null ? 0 : Math.floor((now - s.lastChangeAt) / 1000),
      secondsSinceTap: s.lastTapAt === null ? null : Math.floor((now - s.lastTapAt) / 1000),
      recentTaps: s.taps.filter((time) => now - time <= 20000).length,
    };
  }

  // A free, instant guess at the child's state, shown in the Test tab only.
  function localGuess(now) {
    const settings = getSettings();
    const { stillSeconds, secondsSinceTap, recentTaps } = context(now);
    if (s.lastChangeAt === null) {
      return "—";
    }
    if (s.settling || stillSeconds < 5) {
      return "active";
    }
    if (recentTaps >= settings.burstTaps && s.lastTapAt > s.lastBurstAt) {
      return "struggling?";
    }
    const quietSeconds = secondsSinceTap === null ? stillSeconds : Math.min(stillSeconds, secondsSinceTap);
    if (quietSeconds >= settings.idleAfterS) {
      return "idle?";
    }
    return stillSeconds < settings.firstNudgeS ? "thinking" : "stuck?";
  }

  function snapshot(now) {
    const settings = getSettings();
    const calls = s.callTimes.filter((time) => now - time < 60000).length;
    let nextCheckIn = null;
    if (!s.settling && s.lastChangeAt !== null) {
      nextCheckIn = Math.max(0, Math.ceil(nextCheckpointSeconds(settings) - (now - s.lastChangeAt) / 1000));
    }
    return {
      ...context(now),
      settling: s.settling,
      callsLastMinute: calls,
      nextCheckIn,
      lastReason: s.lastReason,
      guess: localGuess(now),
    };
  }

  return {
    reset,
    noteTap,
    step,
    recordForcedCall,
    context,
    snapshot,
    screenId: () => s.screenId,
  };
}
