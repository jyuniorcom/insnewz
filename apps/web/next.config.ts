import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  output: 'standalone', // for docker compose `app` container
  transpilePackages: ['@insnews/auth'],
  experimental: {
    typedRoutes: true,
  },
};

export default config;
