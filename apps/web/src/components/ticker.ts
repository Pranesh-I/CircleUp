/** A clock in a worker: browsers slow the timers of a page down to one a minute when nobody looks at it, and a call rings for less than that. */
setInterval(() => postMessage(0), 2_500);
