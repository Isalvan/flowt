import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import * as biometrics from '../utils/biometricUnlock';
import { auth, db } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { signInWithGoogle } from '../native/googleSignIn';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { isApiBackend } from '../api/backend';
import { api, ApiError } from '../api/client';
import { getApiSession, nativeGoogleReauth, startApiSession, startGoogleReauth, subscribeApiSession, takeGoogleReauthResult } from '../api/session';
import { isNativeApp } from '../native/platform';
import type { ApiSettings } from '../api/types';

/**
 * API mode: the server keeps the PIN hash (`/flowt/settings/pin`); nothing is hashed or
 * stored in the browser. Changing or removing it needs the current PIN, so the last PIN
 * verified in this tab is kept in memory only (never in storage).
 */
const watchApiUser = (callback: (uid: string | null) => void): (() => void) => {
  startApiSession();
  let last: string | null | undefined;
  const emit = () => {
    const { status, user } = getApiSession();
    if (status === 'loading') return;
    const uid = status === 'signed-in' ? user?.id ?? null : null;
    if (uid !== last) { last = uid; callback(uid); }
  };
  emit();
  return subscribeApiSession(emit);
};

interface PrivacyContextType {
  isLocked: boolean;
  hasPin: boolean;
  /**
   * False until the server (or Firestore) says whether this account has a PIN. Until then
   * `hasPin` is only a placeholder, so screens must not offer "Crear PIN" yet.
   */
  pinStatusKnown: boolean;
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  enableBiometric: () => Promise<boolean>;
  disableBiometric: () => void;
  isPinModalOpen: boolean;
  pinModalMode: 'enter' | 'create' | 'confirm';
  lock: () => void;
  openUnlockModal: (callback?: (success: boolean) => void, options?: { pinOnly?: boolean }) => void;
  openCreateModal: () => void;
  closePinModal: () => void;
  setPin: (pin: string) => Promise<void>;
  verifyAndUnlock: (pin: string) => Promise<boolean>;
  resetPinWithGoogle: () => Promise<boolean>;
  /** Message for a failed "Restablecer con Google" that came back from a redirect (API mode). */
  recoveryError: string | null;
  clearRecoveryError: () => void;
  removePin: () => Promise<void>;
  formatCurrency: (value: number) => string;
  formatPlainCurrency: (value: number) => string;
  maskValue: (value: any) => string;
  pinCallback: ((success: boolean) => void) | null;
  setPinModalMode: (mode: 'enter' | 'create' | 'confirm') => void;
  tempNewPin: string;
  setTempNewPin: (pin: string) => void;
}

function generateSalt(): string {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Array.from(array).map(b => b.toString(16).padStart(2, '0')).join('');
}

// PBKDF2 Hashing
async function hashPinPBKDF2(pin: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const salt = new Uint8Array(saltHex.match(/.{1,2}/g)!.map(byte => parseInt(byte, 16)));
  const hashBuffer = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Fallback for old SHA-256 hashes
async function hashPinLegacy(pin: string): Promise<string> {
  const msgUint8 = new TextEncoder().encode(pin + 'flowt-salt-2026');
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

const PrivacyContext = createContext<PrivacyContextType | undefined>(undefined);

/**
 * `demo`: the sample account. Its figures are made up, so it opens unlocked and the
 * eye shows and hides them without asking for a PIN.
 */
export const PrivacyProvider: React.FC<{ children: React.ReactNode; demo?: boolean }> = ({ children, demo = false }) => {
  const [hasPin, setHasPin] = useState<boolean>(false);
  const [pinStatusKnown, setPinStatusKnown] = useState<boolean>(false);
  const [isLocked, setIsLocked] = useState<boolean>(true);
  const [isPinModalOpen, setIsPinModalOpen] = useState<boolean>(false);
  const [pinModalMode, setPinModalMode] = useState<'enter' | 'create' | 'confirm'>('enter');
  const [tempNewPin, setTempNewPin] = useState<string>('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const clearRecoveryError = useCallback(() => setRecoveryError(null), []);
  const [pinCallback, setPinCallback] = useState<((success: boolean) => void) | null>(null);

  const [memoryPin, setMemoryPin] = useState<string | null>(null);
  const [memorySalt, setMemorySalt] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [, refreshBiometric] = useState(0);
  const biometricEnabled = hasPin && biometrics.biometricEnabled(userId);
  const biometricRequest = useRef<Promise<boolean> | null>(null);
  const automaticAttempted = useRef(false);
  const requestVersion = useRef(0);
  const unlocked = useRef(false);
  const verifiedPin = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void biometrics.biometricAvailable().then(available => {
      if (active) setBiometricAvailable(available);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    unlocked.current = !isLocked;
  }, [isLocked]);

  useEffect(() => {
    return () => { requestVersion.current += 1; };
  }, [userId]);

  const requestBiometric = useCallback(() => {
    if (biometricRequest.current) return biometricRequest.current;
    const version = requestVersion.current;
    const request = biometrics.verifyBiometric(userId).then(success => success && version === requestVersion.current)
      .finally(() => { if (biometricRequest.current === request) biometricRequest.current = null; });
    biometricRequest.current = request;
    return request;
  }, [userId]);

  useEffect(() => {
    if (!hasPin || !isLocked || !biometricEnabled || automaticAttempted.current) return;
    automaticAttempted.current = true;
    const version = requestVersion.current;
    void requestBiometric().then(success => {
      if (success && version === requestVersion.current) {
        unlocked.current = true;
        setIsLocked(false);
      }
    });
  }, [hasPin, isLocked, biometricEnabled, requestBiometric]);

  const disableBiometric = useCallback(() => {
    requestVersion.current += 1;
    biometrics.disableBiometric(userId);
    refreshBiometric(value => value + 1);
  }, [userId]);

  const enableBiometric = useCallback(async () => {
    if (!hasPin || !unlocked.current) return false;
    const version = requestVersion.current;
    const success = await biometrics.enableBiometric(userId);
    if (version !== requestVersion.current) {
      biometrics.disableBiometric(userId);
      return false;
    }
    refreshBiometric(value => value + 1);
    return success;
  }, [hasPin, userId]);

  // Load PIN status on mount and subscribe to auth
  useEffect(() => {
    setIsLocked(true); // Always start locked on app load
    localStorage.removeItem('flowt-security-pin'); // Aggressively clean up plaintext
    
    // Clean sessionStorage when no user, handled in auth observer

    if (isApiBackend) {
      let settingsVersion = 0;
      let disposed = false;
      const unsub = watchApiUser(async (uid) => {
        const version = ++settingsVersion;
        requestVersion.current += 1;
        verifiedPin.current = null;
        automaticAttempted.current = false;
        unlocked.current = false;
        setIsLocked(true);
        setHasPin(false);
        setPinStatusKnown(!uid);
        setIsPinModalOpen(false);
        setPinCallback(null);
        setTempNewPin('');
        setRecoveryError(null);
        setMemoryPin(null);
        setMemorySalt(null);
        setUserId(uid);
        if (!uid) return;
        const stale = () => disposed || version !== settingsVersion;
        // Until the server answers we don't know whether there is a PIN, so keep asking
        // (2 s, 4 s, ... up to 30 s) rather than guessing "no PIN" and offering to create one.
        let data: ApiSettings | null = null;
        for (let attempt = 0; data === null; attempt += 1) {
          try {
            data = (await api.get<{ data: ApiSettings }>('/api/v1/flowt/settings')).data;
          } catch (e) {
            if (stale()) return;
            console.error('Error fetching PIN settings', e);
            await new Promise(resolve => setTimeout(resolve, Math.min(30_000, 2_000 * 2 ** attempt)));
            if (stale()) return;
          }
        }
        if (stale()) return;
        setHasPin(data.has_pin);
        setPinStatusKnown(true);
        const reauth = takeGoogleReauthResult();
        if (reauth?.ok) {
          // Back from "Restablecer con Google": the server lets us drop the PIN once, without it.
          try {
            await api.delete('/api/v1/flowt/settings/pin');
          } catch (e) {
            if (stale()) return;
            console.error('Error resetting PIN:', e);
            setRecoveryError('No se pudo verificar la identidad.');
            setPinModalMode('enter');
            setIsPinModalOpen(true);
            return;
          }
          if (stale()) return;
          biometrics.disableBiometric(uid);
          setHasPin(false);
          unlocked.current = true;
          setIsLocked(false);
          setPinModalMode('create');
          setTempNewPin('');
          setPinCallback(null);
          setIsPinModalOpen(true);
        } else if (reauth) {
          setRecoveryError(reauth.message);
          setPinModalMode('enter');
          setIsPinModalOpen(true);
        }
      });
      return () => { disposed = true; settingsVersion += 1; unsub(); };
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      requestVersion.current += 1;
      if (user) {
        setUserId(user.uid);
        setPinStatusKnown(false);
        try {
          const docRef = doc(db, 'settings', user.uid);
          const snap = await getDoc(docRef);
          if (snap.exists() && snap.data().pin_hash) {
            setHasPin(true);
            setMemoryPin(snap.data().pin_hash);
            setMemorySalt(snap.data().pin_salt || null);
          } else {
            loadFromSession();
          }
        } catch (e) {
          console.error("Error fetching PIN settings", e);
          loadFromSession();
        }
        setPinStatusKnown(true);
      } else {
        setUserId(null);
        setHasPin(false);
        setPinStatusKnown(true);
        setMemoryPin(null);
        setMemorySalt(null);
        sessionStorage.removeItem('flowt-security-pin');
        sessionStorage.removeItem('flowt-pin-salt');
        setIsLocked(true); // Ensure it's locked when logging out
      }
    });

    return () => unsub();
  }, []);

  const loadFromSession = () => {
    const activePin = sessionStorage.getItem('flowt-security-pin');
    const activeSalt = sessionStorage.getItem('flowt-pin-salt');
    if (activePin) {
      setHasPin(true);
      setMemoryPin(activePin);
      setMemorySalt(activeSalt || null);
    } else {
      setHasPin(false);
    }
  };

  // Entering the demo unlocks it; leaving it locks again, like a fresh start.
  const wasDemo = useRef(false);
  useEffect(() => {
    if (demo === wasDemo.current) return;
    wasDemo.current = demo;
    requestVersion.current += 1;
    verifiedPin.current = null;
    setIsPinModalOpen(false);
    setPinCallback(null);
    unlocked.current = demo;
    setIsLocked(!demo);
  }, [demo]);

  const lock = useCallback(() => {
    verifiedPin.current = null;
    automaticAttempted.current = true;
    requestVersion.current += 1;
    unlocked.current = false;
    setIsLocked(true);
  }, []);

  const openUnlockModal = useCallback((callback?: (success: boolean) => void, options?: { pinOnly?: boolean }) => {
    if (demo) {
      unlocked.current = true;
      setIsLocked(false);
      callback?.(true);
      return;
    }
    const openPin = () => {
      setPinModalMode('enter');
      setIsPinModalOpen(true);
      setPinCallback(callback ? () => callback : null);
    };
    if (!biometricEnabled || options?.pinOnly) {
      if (options?.pinOnly) requestVersion.current += 1;
      openPin();
      return;
    }
    const version = requestVersion.current;
    void requestBiometric().then(success => {
      if (version !== requestVersion.current) return;
      if (success) {
        unlocked.current = true;
        setIsLocked(false);
        callback?.(true);
      } else {
        openPin();
      }
    });
  }, [biometricEnabled, requestBiometric, demo]);

  const openCreateModal = useCallback(() => {
    setPinModalMode('create');
    setTempNewPin('');
    setIsPinModalOpen(true);
    setPinCallback(null);
  }, []);

  const closePinModal = useCallback(() => {
    setRecoveryError(null);
    setIsPinModalOpen(false);
    setTempNewPin('');
    setPinCallback(null);
  }, []);

  const setPin = useCallback(async (newPin: string) => {
    if (isApiBackend) {
      await api.put('/api/v1/flowt/settings/pin', { pin: newPin, ...(verifiedPin.current ? { current_pin: verifiedPin.current } : {}) });
      verifiedPin.current = newPin;
      setHasPin(true);
      setIsLocked(false);
      setIsPinModalOpen(false);
      setTempNewPin('');
      return;
    }
    const salt = generateSalt();
    const hashedPin = await hashPinPBKDF2(newPin, salt);
    
    setMemoryPin(hashedPin);
    setMemorySalt(salt);
    sessionStorage.setItem('flowt-security-pin', hashedPin);
    sessionStorage.setItem('flowt-pin-salt', salt);
    localStorage.removeItem('flowt-security-pin'); 
    
    if (userId) {
      try {
        await setDoc(doc(db, 'settings', userId), { pin_hash: hashedPin, pin_salt: salt }, { merge: true });
      } catch (e) {
        console.error("Error saving PIN to DB", e);
      }
    }

    setHasPin(true);
    setIsLocked(false);
    setIsPinModalOpen(false);
    setTempNewPin('');
  }, [userId]);

  const removePin = useCallback(async () => {
    if (isApiBackend) {
      if (!verifiedPin.current) throw new Error('Desbloquea Flowt con tu PIN antes de quitarlo.');
      await api.delete('/api/v1/flowt/settings/pin', { current_pin: verifiedPin.current });
      disableBiometric();
      verifiedPin.current = null;
      setHasPin(false);
      setIsLocked(false);
      return;
    }
    disableBiometric();
    setMemoryPin(null);
    setMemorySalt(null);
    sessionStorage.removeItem('flowt-security-pin');
    sessionStorage.removeItem('flowt-pin-salt');
    localStorage.removeItem('flowt-security-pin');
    
    if (userId) {
      try {
        await setDoc(doc(db, 'settings', userId), { pin_hash: null, pin_salt: null }, { merge: true });
      } catch (e) {
        console.error("Error removing PIN from DB", e);
      }
    }
    setHasPin(false);
    setIsLocked(false);
  }, [userId, disableBiometric]);

  const resetPinWithGoogle = useCallback(async (): Promise<boolean> => {
    // API: full-page round trip through Google; the reset finishes when the app loads again.
    if (isApiBackend) {
      if (!isNativeApp()) {
        startGoogleReauth();
        return new Promise<boolean>(() => {});
      }
      // App: Android gives the ID token in place, so the reset finishes here, as with Firebase.
      if (!(await nativeGoogleReauth())) return false;
      try {
        await api.delete('/api/v1/flowt/settings/pin');
      } catch (error) {
        console.error('Error resetting PIN:', error);
        return false;
      }
      disableBiometric();
      verifiedPin.current = null;
      setHasPin(false);
      setIsLocked(false);
      setPinModalMode('create');
      return true;
    }
    try {
      // Re-authenticate user to prove identity
      const result = await signInWithGoogle(auth, { selectAccount: true });
      
      // Strict check: ensures they signed in with the same active account
      if (userId && result.user.uid !== userId) {
        return false;
      }

      await removePin();
      setPinModalMode('create');
      return true;
    } catch (error) {
      console.error("Error resetting PIN:", error);
      return false;
    }
  }, [userId, removePin, disableBiometric]);

  const verifyAndUnlock = useCallback(async (pin: string): Promise<boolean> => {
    setRecoveryError(null);
    if (isApiBackend) {
      const version = requestVersion.current;
      try {
        await api.post('/api/v1/flowt/settings/pin/verify', { pin });
      } catch (error) {
        // 422 wrong PIN, 423 locked for a few minutes after 5 failures.
        if (error instanceof ApiError && (error.status === 422 || error.status === 423 || error.status === 409)) return false;
        throw error;
      }
      if (version !== requestVersion.current) return false;
      verifiedPin.current = pin;
      setIsLocked(false);
      unlocked.current = true;
      setIsPinModalOpen(false);
      if (pinCallback) pinCallback(true);
      setPinCallback(null);
      return true;
    }
    const activePin = memoryPin || sessionStorage.getItem('flowt-security-pin');
    const activeSalt = memorySalt || sessionStorage.getItem('flowt-pin-salt');
    
    if (!activePin) return false;

    let hashedInput = '';
    if (activeSalt) {
      hashedInput = await hashPinPBKDF2(pin, activeSalt);
    } else {
      hashedInput = await hashPinLegacy(pin);
    }

    if (activePin === hashedInput) {
      setMemoryPin(hashedInput);
      if (activeSalt) setMemorySalt(activeSalt);
      sessionStorage.setItem('flowt-security-pin', hashedInput);
      if (activeSalt) sessionStorage.setItem('flowt-pin-salt', activeSalt);
      localStorage.removeItem('flowt-security-pin'); 
      
      setIsLocked(false);
      unlocked.current = true;
      setIsPinModalOpen(false);
      if (pinCallback) {
        pinCallback(true);
      }
      setPinCallback(null);
      return true;
    }
    return false;
  }, [pinCallback, memoryPin, memorySalt]);

  const formatPlainCurrency = useCallback((value: number): string => {
    // 'always': Spanish only groups from five digits by default, which left 2450,00 € next to 12.450,00 €
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(value);
  }, []);

  const formatCurrency = useCallback((value: number): string => {
    if (isLocked) {
      return '•••• €';
    }
    return formatPlainCurrency(value);
  }, [isLocked, formatPlainCurrency]);

  const maskValue = useCallback((value: any): string => {
    if (isLocked) {
      return '••••';
    }
    return String(value);
  }, [isLocked]);

  return (
    <PrivacyContext.Provider
      value={{
        isLocked,
        hasPin,
        pinStatusKnown: demo || pinStatusKnown,
        biometricAvailable,
        biometricEnabled,
        enableBiometric,
        disableBiometric,
        isPinModalOpen,
        pinModalMode,
        lock,
        openUnlockModal,
        openCreateModal,
        closePinModal,
        setPin,
        verifyAndUnlock,
        resetPinWithGoogle,
        recoveryError,
        clearRecoveryError,
        removePin,
        formatCurrency,
        formatPlainCurrency,
        maskValue,
        pinCallback,
        setPinModalMode,
        tempNewPin,
        setTempNewPin,
      }}
    >
      {children}
    </PrivacyContext.Provider>
  );
};

export const usePrivacy = () => {
  const context = useContext(PrivacyContext);
  if (context === undefined) {
    throw new Error('usePrivacy must be used within a PrivacyProvider');
  }
  return context;
};
