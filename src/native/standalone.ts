import { registerPlugin } from '@capacitor/core';

const InstalledApps = registerPlugin<{ isInstalled(options: { packageName: string }): Promise<{ installed: boolean }> }>('InstalledApps');

/**
 * Inside Aether: is the Flowt app on this phone too? Then only that one notifies (HUB-APP-MOVIL-4).
 * When it cannot be told, assume it is: one notice missing beats every notice twice.
 */
export async function standaloneInstalled(): Promise<boolean> {
  try {
    return (await InstalledApps.isInstalled({ packageName: 'com.isalvan.flowt' })).installed;
  } catch {
    return true;
  }
}
