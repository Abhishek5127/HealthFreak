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
  billing: {
    packageName: string;
    serviceAccountJson: string;
    rtdnVerificationToken: string;
    rtdnAudience: string;
    adminAlertKey: string;
    alertWebhookUrl: string;
    monthlyCallAlertMinutesThreshold: number;
    compedProEmails: string[];
    products: {
      plusSubscriptionId: string;
      plusMonthlyBasePlanId: string;
      plusYearlyBasePlanId: string;
      starterOfferId: string;
      proSubscriptionId: string;
      proMonthlyBasePlanId: string;
      proYearlyBasePlanId: string;
      topupProductId: string;
    };
  };
}

const isProduction = process.env.NODE_ENV === 'production';

export const config: ServerConfig = {
  port: parseInt(process.env.PORT || '3001', 10),
  livekit: {
    url: process.env.LIVEKIT_URL || (isProduction ? '' : 'wss://healthfreak-demo.livekit.cloud'),
    apiKey: process.env.LIVEKIT_API_KEY || (isProduction ? '' : 'devkey_healthfreak'),
    apiSecret: process.env.LIVEKIT_API_SECRET || (isProduction ? '' : 'secret_healthfreak_livekit_agent_2026'),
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
  billing: {
    packageName: process.env.GOOGLE_PLAY_PACKAGE_NAME || 'com.healthfreak.app',
    serviceAccountJson: process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON || '',
    rtdnVerificationToken: process.env.GOOGLE_PLAY_RTDN_TOKEN || '',
    rtdnAudience: process.env.GOOGLE_PLAY_RTDN_AUDIENCE || '',
    adminAlertKey: process.env.BILLING_ADMIN_ALERT_KEY || '',
    alertWebhookUrl: process.env.USAGE_ALERT_WEBHOOK_URL || '',
    monthlyCallAlertMinutesThreshold: parseInt(process.env.MONTHLY_CALL_ALERT_MINUTES || '2000', 10),
    compedProEmails: (process.env.COMPED_PRO_EMAILS ?? '')
      .split(',')
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean),
    products: {
      plusSubscriptionId: process.env.PLAY_PLUS_SUBSCRIPTION_ID || 'hf_plus',
      plusMonthlyBasePlanId: process.env.PLAY_PLUS_MONTHLY_BASE_PLAN_ID || 'plus-monthly',
      plusYearlyBasePlanId: process.env.PLAY_PLUS_YEARLY_BASE_PLAN_ID || 'plus-yearly',
      starterOfferId: process.env.PLAY_STARTER_OFFER_ID || 'starter-intro-3d',
      proSubscriptionId: process.env.PLAY_PRO_SUBSCRIPTION_ID || 'hf_pro',
      proMonthlyBasePlanId: process.env.PLAY_PRO_MONTHLY_BASE_PLAN_ID || 'pro-monthly',
      proYearlyBasePlanId: process.env.PLAY_PRO_YEARLY_BASE_PLAN_ID || 'pro-yearly',
      topupProductId: process.env.PLAY_TOPUP_PRODUCT_ID || 'hf_topup_30m',
    },
  },
};

export { COACH_NAME } from './constants.js';

