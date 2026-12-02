import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  turbopack: { root: path.resolve(__dirname) },
  // Permit the LAN address used to open the dev server from another device.
  allowedDevOrigins: ["192.168.1.37"],
};

export default nextConfig;
