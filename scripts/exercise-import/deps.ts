import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';

const serverPkgPath = path.resolve(__dirname, '../../server/package.json');
const serverRequire = createRequire(serverPkgPath);

const dotenv: { config: (opts: { path: string }) => void } = serverRequire('dotenv');
const { Pool }: { Pool: new (config: any) => any } = serverRequire('pg');
const { createClient }: { createClient: (url: string, key: string) => any } = serverRequire('@supabase/supabase-js');
const { GoogleGenAI, Type }: { GoogleGenAI: new (opts: { apiKey: string }) => any; Type: any } =
  serverRequire('@google/genai');
const { z }: { z: any } = serverRequire('zod');

export function loadServerEnv(): void {
  const candidates = [
    path.resolve(__dirname, '../../server/.env'),
    path.resolve(__dirname, '../../.env'),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath });
    }
  }
}

export { Pool, createClient, GoogleGenAI, Type, z };
