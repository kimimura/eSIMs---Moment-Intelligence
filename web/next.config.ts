import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const config: NextConfig = {
  // This app has its own lockfile inside the backend repo; keep Next from treating the repo root as its workspace.
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
};

export default config;
