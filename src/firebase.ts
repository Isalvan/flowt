import { initializeApp } from "firebase/app";
import { getAuth, indexedDBLocalPersistence, initializeAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { isNativeApp } from "./native/platform";

const firebaseConfig = {
  // Without a key the SDK throws on load; a placeholder lets the demo and the aether-backend
  // mode run without a Firebase project (nothing calls Firebase in those modes).
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'not-configured',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);
// In the app, Google sign-in goes through Android (see native/googleSignIn.ts): skip the
// popup/redirect machinery, whose hidden iframe cannot load inside the web view.
export const auth = isNativeApp() ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
export const db = getFirestore(app);
