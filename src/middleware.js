function wrapFailure(caught) {
  if (caught instanceof Error) {
    return caught;
  }
  return new Error("rate limit middleware failed", { cause: caught });
}

export function createRateLimitMiddleware(limiter) {
  if (
    limiter === null ||
    typeof limiter !== "object" ||
    Array.isArray(limiter) ||
    typeof limiter.acquire !== "function" ||
    typeof limiter.reset !== "function"
  ) {
    throw new TypeError("limiter must provide acquire and reset methods");
  }

  return async function rateLimitMiddleware(req, res, next) {
    let decision;
    let failure;
    try {
      decision = await limiter.acquire(req.ip, 1);
    } catch (caught) {
      failure = wrapFailure(caught);
    }

    if (failure === undefined) {
      try {
        if (!decision.allowed) {
          res.status(429).json({
            error: "rate_limit_exceeded",
            remaining: decision.remaining,
            resetAt: decision.resetAt,
          });
          return;
        }
      } catch (caught) {
        failure = wrapFailure(caught);
      }
    }

    if (failure !== undefined) {
      next(failure);
      return;
    }
    next();
  };
}
