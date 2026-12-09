export const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

export function normalizeOptions(options) {
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError("options must be an object");
  }
  const limit = options.limit;
  const windowMs = options.windowMs;
  const now = options.now;
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new RangeError("limit must be a positive safe integer");
  }
  if (!Number.isSafeInteger(windowMs) || windowMs <= 0) {
    throw new RangeError("windowMs must be a positive safe integer");
  }
  if (now !== undefined && typeof now !== "function") {
    throw new TypeError("now must be a function");
  }
  return {
    limit,
    windowMs,
    now: now === undefined ? () => Date.now() : now,
  };
}

export function assertKey(key) {
  if (typeof key !== "string" || key.length === 0) {
    throw new TypeError("key must be a non-empty string");
  }
}

export function normalizeCost(cost) {
  if (cost === undefined) {
    return 1;
  }
  if (!Number.isSafeInteger(cost) || cost <= 0) {
    throw new RangeError("cost must be a positive safe integer");
  }
  return cost;
}

export function sampleTime(state) {
  const now = state.nowFn;
  let value;
  try {
    value = now();
  } catch (cause) {
    throw new Error("now() threw", { cause });
  }
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > MAX_SAFE_INTEGER - state.windowMs
  ) {
    throw new RangeError(
      "now() must return a safe integer from 0 through MAX_SAFE_INTEGER - windowMs",
    );
  }
  const t = value === 0 ? 0 : value;
  if (state.lastSample !== null && t < state.lastSample) {
    throw new RangeError("now() must not move backwards");
  }
  state.lastSample = t;
  return t;
}

export function makeDecision(allowed, remaining, resetAt) {
  return {
    allowed,
    remaining,
    resetAt,
  };
}
