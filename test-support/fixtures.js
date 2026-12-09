import { FixedWindow, SlidingWindow, TokenBucket } from "limitkit";

export const MAX = Number.MAX_SAFE_INTEGER;

export function makeClock(initial = 0) {
  let value = initial;
  let throwing = false;
  let thrown;
  let count = 0;

  return {
    now() {
      count += 1;
      if (throwing) {
        throw thrown;
      }
      return value;
    },
    set(next) {
      value = next;
      throwing = false;
    },
    setThrow(next) {
      throwing = true;
      thrown = next;
    },
    reads() {
      return count;
    },
  };
}

export function makeExchange(ip) {
  const events = [];
  const req = { ip };
  const res = {
    status(code) {
      events.push(["status", code]);
      return res;
    },
    json(body) {
      events.push(["json", body]);
      return res;
    },
  };
  const next = (...args) => {
    if (args.length === 0) {
      events.push(["next"]);
    } else {
      events.push(["next", args[0]]);
    }
  };
  return { req, res, next, events };
}

export const implementations = [
  {
    id: "sliding",
    profile: "sliding",
    create: (options) => new SlidingWindow(options),
  },
  {
    id: "fixed",
    profile: "fixed",
    create: (options) => new FixedWindow(options),
  },
  {
    id: "token",
    profile: "token",
    create: (options) => new TokenBucket(options),
  },
];
