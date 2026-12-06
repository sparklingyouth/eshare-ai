import type { NextConfig } from "next";

const config: NextConfig = {
  outputFileTracingIncludes: { "/": ["./data/public-facilities.json"] },
};

export default config;
