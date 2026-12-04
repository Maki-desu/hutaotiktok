import { fcmMockState } from "./mock-fcm";

export function cert(svc: unknown) {
  return { svc };
}

export function getApps() {
  return fcmMockState.getApps();
}

export function initializeApp(options: unknown, name?: string) {
  return fcmMockState.initializeApp(options, name);
}
