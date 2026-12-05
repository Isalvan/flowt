import { isApiBackend } from '../api/backend';

/** Bank-email reading is configured from the app only when it runs on aether-backend. */
export const mailSettingsAvailable = () => isApiBackend;

/** `?gmail=connected|error` is how the backend tells us how the Google consent went. */
export const gmailReturnResult = (search = typeof window === 'undefined' ? '' : window.location.search): 'connected' | 'error' | null => {
  const value = new URLSearchParams(search).get('gmail');
  return value === 'connected' || value === 'error' ? value : null;
};

export const clearGmailReturn = () => {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('gmail')) return;
  url.searchParams.delete('gmail');
  window.history.replaceState(window.history.state, '', url.toString());
};
