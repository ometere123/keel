/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: '../../.next',
  transpilePackages: ['@keel/engine'],
  async redirects() {
    return [{ source: '/', destination: '/overview', permanent: false }];
  },
};

export default nextConfig;
