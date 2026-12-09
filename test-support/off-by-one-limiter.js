import { SlidingWindow } from "limitkit";

export class OffByOneLimiter {
  constructor({ limit, windowMs, now }) {
    this.inner = new SlidingWindow({ limit: limit + 1, windowMs, now });
  }

  acquire(...args) {
    return this.inner.acquire(...args);
  }

  reset(...args) {
    return this.inner.reset(...args);
  }
}
