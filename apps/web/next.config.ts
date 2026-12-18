import type { NextConfig } from 'next';

// When API_INTERNAL_URL is set (Railway private network), the console serves the
// public API under the same domain: /v1/* is forwarded unchanged to the API, so
// mobile apps and webhooks keep using https://<domain>/v1.
const apiInternalUrl = process.env.API_INTERNAL_URL?.trim().replace(/\/$/, '');

const nextConfig: NextConfig = {
  output: 'standalone',
  async rewrites() {
    if (!apiInternalUrl) return [];
    return [{ source: '/v1/:path*', destination: `${apiInternalUrl}/v1/:path*` }];
  },
};

export default nextConfig;
