export type FleetEventType =
  | "device_checkin"
  | "update_request"
  | "update_request_updated"
  | "release_changed";

export interface FleetEventPayload {
  type: FleetEventType;
  at: string;
}

type FleetEventListener = (event: FleetEventPayload) => void;

const listeners = new Set<FleetEventListener>();

export function subscribeFleetEvents(listener: FleetEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitFleetEvent(type: FleetEventType): void {
  const payload: FleetEventPayload = {
    type,
    at: new Date().toISOString(),
  };

  for (const listener of Array.from(listeners)) {
    try {
      listener(payload);
    } catch {
      /* ignore listener errors so one broken stream never impacts others */
    }
  }
}
