/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  poweredByHeader: false,
  // pptxgenjs asks for node:fs and node:https, which it never uses in the browser.
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:/, resource => {
        resource.request = resource.request.replace(/^node:/, '');
      }));
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, https: false, os: false, path: false };
    }
    return config;
  },
  output: 'standalone',
  // Next 15.5's file trace leaves these runtime files out of server bundles, which
  // breaks serverless hosts ("Cannot find module ../../lib/framework/boundary-constants").
  outputFileTracingIncludes: {
    '**/*': [
      './node_modules/next/dist/lib/framework/**/*.js',
      './node_modules/next/dist/server/get-page-files.js',
      './node_modules/next/dist/pages/_error.js',
    ],
  },
};
