// This API binds to loopback. Forwarded IP headers are untrusted. Share one bounded bucket per process.
export function localRequestLimit(limit = 240, clock = Date.now) {
  let ends = 0, used = 0;
  return (_req, res, next) => {
    const now = clock();
    if (now >= ends) {ends = now + 60000; used = 0;}
    if (++used <= limit) return next();
    if (used === limit+1) console.warn('Npay API request limit reached.');
    res.setHeader('Retry-After', String(Math.ceil((ends-now)/1000)));
    return res.status(429).json({message:'Too many requests. Try again shortly.'});
  };
}
