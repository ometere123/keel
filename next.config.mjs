/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: '../../.next',
  transpilePackages: ['@keel/engine'],
  experimental: { typedRoutes: true },
};

export default nextConfig;
