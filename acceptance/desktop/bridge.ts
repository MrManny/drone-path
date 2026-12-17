import type { AppBridge } from 'drone-path-desktop/shared/ipc';

// Types the renderer globals that page.evaluate callbacks read against the app's shared bridge contract.
declare global {
  interface Window {
    dronepath?: AppBridge;
    __acceptanceLaunchMarker?: string;
  }
}
