/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    // Lets an open tab notice that a newer version was deployed (lib/version.ts)
    NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "",
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
