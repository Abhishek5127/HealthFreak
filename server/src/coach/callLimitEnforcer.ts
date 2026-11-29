import { config } from '../config/index.js';

export interface CallLimitDecision {
  allowed: boolean;
  wrap_up: boolean;
  end: boolean;
  elapsedSeconds: number;
  softLimitSeconds: number;
  hardLimitSeconds: number;
  isFirstCall: boolean;
  isCrisis: boolean;
  isFinalTurn?: boolean;
  promptInstruction?: string;
  errorMessage?: string;
}

export interface EvaluateLimitsParams {
  callStartedAt: Date | string;
  now?: Date;
  completedCallsCount?: number;
  isCrisis?: boolean;
  isAlreadyEnded?: boolean;
}

export class CallLimitEnforcer {
  public static getSoftLimitSeconds(isFirstCall: boolean, isCrisis: boolean): number {
    const base = isFirstCall
      ? parseInt(process.env.CALL_FIRST_SOFT_WRAP_SECONDS || '600', 10)
      : parseInt(process.env.CALL_SOFT_WRAP_SECONDS || '360', 10);
    const crisisExtra = isCrisis
      ? parseInt(process.env.CALL_CRISIS_EXTENSION_SECONDS || '300', 10)
      : 0;
    return base + crisisExtra;
  }

  public static getHardLimitSeconds(isFirstCall: boolean, isCrisis: boolean): number {
    const base = isFirstCall
      ? parseInt(process.env.CALL_FIRST_HARD_END_SECONDS || '720', 10)
      : parseInt(process.env.CALL_HARD_END_SECONDS || '480', 10);
    const crisisExtra = isCrisis
      ? parseInt(process.env.CALL_CRISIS_EXTENSION_SECONDS || '300', 10)
      : 0;
    return base + crisisExtra;
  }

  /**
   * Pure evaluation of call time limits against an injected clock (now).
   */
  public static evaluateLimits(params: EvaluateLimitsParams): CallLimitDecision {
    const now = params.now || new Date();
    const started = typeof params.callStartedAt === 'string'
      ? new Date(params.callStartedAt)
      : params.callStartedAt;
    
    const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - started.getTime()) / 1000));
    const isFirstCall = (params.completedCallsCount || 0) === 0;
    const isCrisis = Boolean(params.isCrisis);

    const softLimitSeconds = this.getSoftLimitSeconds(isFirstCall, isCrisis);
    const hardLimitSeconds = this.getHardLimitSeconds(isFirstCall, isCrisis);

    // If call was already flagged ended / closed on a prior turn
    if (params.isAlreadyEnded) {
      return {
        allowed: false,
        wrap_up: true,
        end: true,
        elapsedSeconds,
        softLimitSeconds,
        hardLimitSeconds,
        isFirstCall,
        isCrisis,
        errorMessage: 'Call duration limit exceeded. This call session has ended.',
      };
    }

    // Hard limit reached or exceeded: deliver final goodbye and end call
    if (elapsedSeconds >= hardLimitSeconds) {
      return {
        allowed: true,
        wrap_up: true,
        end: true,
        isFinalTurn: true,
        elapsedSeconds,
        softLimitSeconds,
        hardLimitSeconds,
        isFirstCall,
        isCrisis,
        promptInstruction:
          '[CALL TERMINATION REQUIRED]: The call time limit has been reached. Deliver a polite, warm goodbye in 1 sentence wishing the user well and conclude the call immediately. Do not ask further questions.',
      };
    }

    // Soft limit reached or exceeded: start wrapping up
    if (elapsedSeconds >= softLimitSeconds) {
      return {
        allowed: true,
        wrap_up: true,
        end: false,
        elapsedSeconds,
        softLimitSeconds,
        hardLimitSeconds,
        isFirstCall,
        isCrisis,
        promptInstruction:
          '[WRAP-UP REQUIRED]: The call time limit is approaching. In 1 to 2 short sentences, summarize the main next step or takeaway, and begin wrapping up the call.',
      };
    }

    // Within normal limits
    return {
      allowed: true,
      wrap_up: false,
      end: false,
      elapsedSeconds,
      softLimitSeconds,
      hardLimitSeconds,
      isFirstCall,
      isCrisis,
    };
  }
}
