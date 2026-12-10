const sections = { overview: 'overview', markets: 'markets', positions: 'positions', 'decision-lab': 'lab', execution: 'execution', risk: 'risk', activity: 'activity', settings: 'overview' };

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: '../../.next',
  transpilePackages: ['@keel/engine'],
  async redirects() {
    return Object.entries(sections).map(([route, anchor]) => ({ source: `/${route}`, destination: `/#${anchor}`, permanent: false }));
  },
};

export default nextConfig;
