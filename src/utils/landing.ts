import { isNativeApp } from '../native/platform';

// Signed-out visitors to "/" see the public landing; "/entrar" is the sign-in screen it links to.

export const SIGN_IN_PATH = '/entrar';
// Vite's dev server answers "/landing/" with the app shell, so point at the file there.
export const LANDING_URL = import.meta.env.DEV ? '/landing/index.html' : '/landing/';

// Set while a real account is signed in, so the landing redirect can run before React and Firebase load.
const SIGNED_IN_HINT = 'flowt:signed-in';

export function rememberSignedIn(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN_HINT, '1');
    else localStorage.removeItem(SIGNED_IN_HINT);
  } catch {
    // Storage blocked: the visitor simply sees the landing next time.
  }
}

function hasSignedInHint(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_HINT) === '1';
  } catch {
    return false;
  }
}

function isInstalledApp(): boolean {
  if (isNativeApp()) return true;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

// aether-backend sends Google sign-ins back to "/?google=…" before the signed-in hint exists.
function isGoogleReturn(): boolean {
  return new URLSearchParams(window.location.search).has('google');
}

/** The installed app, anyone who has signed in before and a Google return go straight to Flowt. */
export function shouldOpenLanding(): boolean {
  return window.location.pathname === '/' && !hasSignedInHint() && !isInstalledApp() && !isGoogleReturn();
}
