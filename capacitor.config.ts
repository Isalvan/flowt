import type { CapacitorConfig } from '@capacitor/cli';

// The Android app wraps the same Vite build as the web (dist/). Keep appId stable:
// Firebase, the signing key and Google sign-in are all registered against it.
// appId and hostname come from flowt.config.json (npm run config:apply), not edited here.
const config: CapacitorConfig = {
  appId: 'com.isalvan.flowt',
  appName: 'Flowt',
  webDir: 'dist',
  server: {
    // Serve the bundled files from the website's own host instead of https://localhost, so
    // the app sends the same Origin as the website: aether-backend only allows that one, and
    // its session cookies only travel within aetherhub.es.
    // Requests to this host never reach the network: Capacitor answers them from the APK.
    hostname: 'flowt.aetherhub.es',
    androidScheme: 'https',
  },
  // Painted behind the web layer while it loads and around it under the system bars.
  backgroundColor: '#080a10',
  android: {
    // Production builds never load plain-HTTP content.
    allowMixedContent: false,
  },
  plugins: {
    SystemBars: {
      // web/ declares viewport-fit=cover, so on WebView 140+ the page draws under the system bars
      // and clears them with env(safe-area-inset-*); older WebViews are padded by Android.
      insetsHandling: 'native',
    },
    SplashScreen: {
      launchShowDuration: 0,
      backgroundColor: '#080a10',
    },
    FirebaseAuthentication: {
      // The native plugin only fetches a Google ID token; the Firebase JS SDK keeps owning the session.
      skipNativeAuth: true,
      providers: ['google.com'],
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
