import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { getCoachHmacSecret } from './secrets.js';

// Robust .env resolution whether launched from root or server/
const possibleEnvPaths = [
  path.resolve(process.cwd(), 'server/.env'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../../.env'),
];

for (const envPath of possibleEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

export interface ServerConfig {
  port: number;
  livekit: {
    url: string;
    apiKey: string;
    apiSecret: string;
    sipTrunkId: string;
  };
  voiceProvider: 'sarvam' | 'gemini' | 'openai';
  sarvam: {
    apiKey: string;
    speaker: string;
    chatModel: string;
    ttsModel: string;
  };
  gemini: {
    apiKey: string;
    model: string;
    visionModel: string;
  };
  openai: {
    apiKey: string;
    model: string;
  };
  exotel: {
    accountSid: string;
    apiKey: string;
    apiToken: string;
    callerId: string;
  };
  redis: {
    url: string;
    mockFallback: boolean;
  };
  callingLimits: {
    maxDurationSeconds: number; // 600s = 10 mins
    maxConcurrentCalls: number; // 5 for free tier, scalable up to 50
    dailyQuotaPerUser: number;   // 3 calls per day
    quietHoursStartHourIST: number; // 20 (8 PM IST)
    quietHoursEndHourIST: number;   // 9 (9 AM IST)
  };
  privacy: {
    syntheticDataMode: boolean;
    transcriptRetentionDays: number;
  };
  coach: {
    memoryEnabled: boolean;
    planEnabled: boolean;
    schedulingEnabled: boolean;
    proactiveMessagesEnabled: boolean;
    phoneCallsEnabled: boolean;
    agentName: string;
    explicitDispatchEnabled: boolean;
    livekitEnabled: boolean;
    hmacSecret: string;
  };
  supabase: {
    url: string;
    anonKey: string;
    serviceRoleKey: string;
    databaseUrl: string;
  };
}

const isProduction = process.env.NODE_ENV === 'production';

export const config: ServerConfig = {
  port: parseInt(process.env.PORT || '3001', 10),
  livekit: {
    url: process.env.LIVEKIT_URL || (isProduction ? '' : 'wss://healthfreak-demo.livekit.cloud'),
    apiKey: process.env.LIVEKIT_API_KEY || (isProduction ? '' : 'devkey_healthfreak'),
    apiSecret: process.env.LIVEKIT_API_SECRET || (isProduction ? '' : 'secret_healthfreak_livekit_agent_2026'),
    sipTrunkId: process.env.LIVEKIT_SIP_TRUNK_ID || 'ST_EXOTEL_INDIA_01',
  },
  voiceProvider: (process.env.VOICE_PROVIDER === 'openai'
    ? 'openai'
    : process.env.VOICE_PROVIDER === 'gemini'
    ? 'gemini'
    : 'sarvam') as 'sarvam' | 'gemini' | 'openai',
  sarvam: {
    apiKey: process.env.SARVAM_API_KEY || '',
    speaker: process.env.SARVAM_SPEAKER || 'shubh',
    chatModel: process.env.SARVAM_CHAT_MODEL || 'sarvam-105b-conversations',
    ttsModel: process.env.SARVAM_TTS_MODEL || 'bulbul:v3',
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || (isProduction ? '' : 'AIzaSyDemoKeyForGeminiLiveFreeTier2026'),
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    visionModel: process.env.GEMINI_VISION_MODEL || 'gemini-3.8-flash',
  },
  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
    model: process.env.OPENAI_MODEL || 'gpt-4o-realtime-preview',
  },
  exotel: {
    accountSid: process.env.EXOTEL_SID || (isProduction ? '' : 'exotel_sid_healthfreak'),
    apiKey: process.env.EXOTEL_API_KEY || (isProduction ? '' : 'exotel_api_key_mock'),
    apiToken: process.env.EXOTEL_API_TOKEN || (isProduction ? '' : 'exotel_token_mock'),
    callerId: process.env.EXOTEL_CALLER_ID || '+918047100000',
  },
  redis: {
    url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    mockFallback: true, // Gracefully use in-memory queue if Redis is not running locally
  },
  callingLimits: {
    maxDurationSeconds: parseInt(process.env.MAX_CALL_DURATION_SECONDS || '600', 10),
    maxConcurrentCalls: parseInt(process.env.MAX_CONCURRENT_CALLS || '5', 10),
    dailyQuotaPerUser: parseInt(process.env.DAILY_CALL_QUOTA_PER_USER || '3', 10),
    quietHoursStartHourIST: 20, // 8 PM IST
    quietHoursEndHourIST: 9,    // 9 AM IST
  },
  privacy: {
    syntheticDataMode:
      process.env.NODE_ENV === 'production'
        ? false
        : process.env.SYNTHETIC_DATA_MODE === 'true' || process.env.SYNTHETIC_DATA_MODE === '1',
    transcriptRetentionDays: parseInt(process.env.TRANSCRIPT_RETENTION_DAYS || '90', 10),
  },
  coach: {
    memoryEnabled: process.env.COACH_MEMORY_ENABLED !== 'false',
    planEnabled: process.env.COACH_PLAN_ENABLED !== 'false',
    schedulingEnabled: process.env.COACH_SCHEDULING_ENABLED !== 'false',
    proactiveMessagesEnabled: process.env.COACH_PROACTIVE_MESSAGES_ENABLED === 'true',
    phoneCallsEnabled: process.env.COACH_PHONE_CALLS_ENABLED === 'true',
    agentName: process.env.LIVEKIT_AGENT_NAME || 'healthfreak-coach',
    explicitDispatchEnabled: process.env.COACH_EXPLICIT_DISPATCH_ENABLED !== 'false',
    livekitEnabled: process.env.COACH_LIVEKIT_ENABLED === 'true',
    hmacSecret: getCoachHmacSecret(),
  },
  supabase: {
    url: process.env.SUPABASE_URL || '',
    anonKey: process.env.SUPABASE_ANON_KEY || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    databaseUrl: process.env.DATABASE_URL || '',
  },
};

export { COACH_NAME } from './constants.js';

