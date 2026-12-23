import type { NextConfig } from "next";

/** The app is a set of static files; everything that needs a server is in worker/. */
const config: NextConfig = { output: "export", reactStrictMode: true };
export default config;
