process.env.NEXT_TELEMETRY_DISABLED = '1';

const production = process.env.NODE_ENV === 'production';
const proxyAtEdge = process.env.NPAY_SAME_ORIGIN_PROXY === 'true';
const apiOrigin = process.env.NPAY_API_ORIGIN?.trim() ?? (production ? '' : 'http://127.0.0.1:4100');
if (!proxyAtEdge && !apiOrigin) {
  throw new Error('Set NPAY_API_ORIGIN to the Npay API origin before building the production admin dashboard.');
}

let parsedApiOrigin;
if (!proxyAtEdge) {
  try {
    parsedApiOrigin = new URL(apiOrigin);
  } catch {
    throw new Error('NPAY_API_ORIGIN must be an origin such as https://api.example.com.');
  }
  if (parsedApiOrigin.origin !== apiOrigin || parsedApiOrigin.username || parsedApiOrigin.password ||
      (production && parsedApiOrigin.protocol !== 'https:')) {
    throw new Error('NPAY_API_ORIGIN must be a bare HTTPS origin in production.');
  }
}

export default {
  ...(process.env.NPAY_RELEASE_COMMIT && { generateBuildId: async () => process.env.NPAY_RELEASE_COMMIT }),
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  experimental: { proxyClientMaxBodySize: '12mb' },
  async rewrites() {
    if (proxyAtEdge) return [];
    return [{
      source: '/v1/admin/:path*',
      destination: `${parsedApiOrigin.origin}/v1/admin/:path*`,
    }];
  },
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }];
  },
};
