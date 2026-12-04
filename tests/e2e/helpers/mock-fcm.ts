export interface FcmMulticastPayload {
  tokens: string[];
  notification?: {
    title?: string;
    body?: string;
  };
  data?: Record<string, string>;
  android?: {
    notification?: {
      channelId?: string;
    };
  };
}

export interface FcmBatchResponse {
  success: boolean;
  error?: {
    code: string;
    message?: string;
  };
}

class MockFcmState {
  public apps: Array<{ name: string; options: unknown }> = [];
  public multicastCalls: FcmMulticastPayload[] = [];
  public invalidTokenErrors = new Map<string, string>();

  reset(): void {
    this.apps = [];
    this.multicastCalls = [];
    this.invalidTokenErrors.clear();
  }

  setInvalidToken(
    token: string,
    code = "messaging/registration-token-not-registered",
  ): void {
    this.invalidTokenErrors.set(token, code);
  }

  getApps() {
    return this.apps;
  }

  initializeApp(options: unknown, name = "[DEFAULT]") {
    const existing = this.apps.find((a) => a.name === name);
    if (existing) return existing;
    const created = { name, options };
    this.apps.push(created);
    return created;
  }

  async sendEachForMulticast(payload: FcmMulticastPayload) {
    this.multicastCalls.push({
      tokens: [...payload.tokens],
      notification: payload.notification ? { ...payload.notification } : undefined,
      data: payload.data ? { ...payload.data } : undefined,
      android: payload.android
        ? {
            notification: payload.android.notification
              ? { ...payload.android.notification }
              : undefined,
          }
        : undefined,
    });

    const responses: FcmBatchResponse[] = payload.tokens.map((token) => {
      const errorCode = this.invalidTokenErrors.get(token);
      if (errorCode) {
        return {
          success: false,
          error: {
            code: errorCode,
            message: `Simulated FCM failure (${errorCode})`,
          },
        };
      }
      return { success: true };
    });

    const successCount = responses.filter((r) => r.success).length;
    return {
      successCount,
      failureCount: responses.length - successCount,
      responses,
    };
  }
}

export const fcmMockState = new MockFcmState();

export function resetMockFcm(): void {
  fcmMockState.reset();
}
