import { fcmMockState, type FcmMulticastPayload } from "./mock-fcm";

export function getMessaging(_app?: unknown) {
  return {
    sendEachForMulticast: (payload: FcmMulticastPayload) =>
      fcmMockState.sendEachForMulticast(payload),
  };
}
