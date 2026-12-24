import { Capacitor } from '@capacitor/core';

/** True inside the Android (or iOS) app built with Capacitor, false in any browser or PWA. */
export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

/** True when Flowt was opened inside the Aether app, which keeps the Hub behind it in the history. */
export const insideAether = (): boolean => navigator.userAgent.includes('AetherApp');
