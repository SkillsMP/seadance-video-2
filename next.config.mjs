import bundleAnalyzer from '@next/bundle-analyzer';
import { createMDX } from 'fumadocs-mdx/next';
import createNextIntlPlugin from 'next-intl/plugin';

const withMDX = createMDX();

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === 'true',
});

const withNextIntl = createNextIntlPlugin({
  requestConfig: './src/core/i18n/request.ts',
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  output:
    process.env.VERCEL || process.platform === 'win32'
      ? undefined
      : 'standalone',
  reactStrictMode: false,
  pageExtensions: ['ts', 'tsx', 'js', 'jsx', 'md', 'mdx'],
  images: {
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    qualities: [60, 70, 75],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*',
      },
    ],
  },
  async redirects() {
    return [
      {
        source: '/posts',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/showcase',
        destination: '/#showcases',
        permanent: true,
      },
      {
        source: '/showcases',
        destination: '/#showcases',
        permanent: true,
      },
      {
        source: '/blog/category',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/blog/category/:slug*',
        destination: '/blog',
        permanent: true,
      },
      {
        source: '/prompts',
        destination: '/#generator',
        permanent: false,
      },
      {
        source: '/create',
        destination: '/#generator',
        permanent: true,
      },
      {
        source: '/hairstyles',
        destination: '/#generator',
        permanent: true,
      },
      {
        source: '/ai-image-generator',
        destination: '/#generator',
        permanent: false,
      },
      {
        source: '/ai-video-generator',
        destination: '/',
        permanent: true,
      },
      {
        source: '/chat',
        destination: '/',
        permanent: true,
      },
      {
        source: '/chat/:path*',
        destination: '/',
        permanent: true,
      },
      {
        source: '/docs/:path*',
        destination: '/',
        permanent: false,
      },
      // P1 SEO duplicate/cannibalization consolidations (301)
      {
        source: '/seedance-pricing',
        destination: '/seedance-2-5/pricing',
        permanent: true,
      },
      {
        source: '/seedance/platforms',
        destination: '/seedance-2-5/platforms',
        permanent: true,
      },
      {
        source: '/seedance-2-5/examples',
        destination: '/seedance-examples',
        permanent: true,
      },
      {
        source: '/seedance-2-5/api',
        destination: '/seedance-api',
        permanent: true,
      },
      {
        source: '/seedance/versions',
        destination: '/blog/seedance-release-history',
        permanent: true,
      },
      {
        source: '/blog/seedance-2-5-release-date-and-overview',
        destination: '/blog/seedance-release-history',
        permanent: true,
      },
      {
        source: '/blog/seedance-review-reddit',
        destination: '/blog/seedance-2-5-review-reddit',
        permanent: true,
      },
      {
        source: '/blog/seedance-2-0-resolution-guide',
        destination: '/blog/seedance-2-5-1080p-guide',
        permanent: true,
      },
      // P2 SEO low-performing orphan page consolidations (301)
      {
        source: '/seedance/video-to-video',
        destination: '/seedance-2-5/reference-to-video',
        permanent: true,
      },
      {
        source: '/use-cases/seedance-ugc-video',
        destination: '/seedance-examples',
        permanent: true,
      },
      {
        source: '/blog/seedance-2-5-long-video-extension-guide',
        destination: '/how-to-use-seedance',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/imgs/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        // Allow OAuth popups to retain window.opener after cross-origin navigation
        source: '/:path*',
        headers: [
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
          },
        ],
      },
    ];
  },
  turbopack: {
    resolveAlias: {
      // fs: {
      //   browser: './empty.ts', // We recommend to fix code imports before using this method
      // },
    },
  },
  experimental: {
    turbopackFileSystemCacheForDev: true,
    // Disable mdxRs for Vercel deployment compatibility with fumadocs-mdx
    ...(process.env.VERCEL ? {} : { mdxRs: true }),
  },
  reactCompiler: true,
};

export default withBundleAnalyzer(withNextIntl(withMDX(nextConfig)));
