/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  poweredByHeader: false,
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
