import nextVitals from 'eslint-config-next/core-web-vitals';

export default [
  ...nextVitals,
  { settings: { next: { rootDir: 'apps/web/' } }, rules: { '@next/next/no-img-element': 'off' } },
];
