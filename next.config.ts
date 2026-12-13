import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // BoxLite ships a native module; load it from node_modules at run time.
  serverExternalPackages: ["@boxlite-ai/boxlite"],
  // The engine files are copied into each sandbox, so the server bundle must carry them.
  outputFileTracingIncludes: { "/api/check": ["./engine/budget.py", "./engine/standards.json", "./engine/serve.py"] },
};

export default nextConfig;
