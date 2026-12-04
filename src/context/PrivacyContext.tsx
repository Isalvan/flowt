import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import * as biometrics from '../utils/biometricUnlock';
import { auth, db } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { signInWithGoogle } from '../native/googleSignIn';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { PinSaveError } from './pinErrors';

interface PrivacyContextType {
  isLocked: boolean;
  hasPin: boolean;
  /** False until the saved PIN has been read: till then nobody may offer to create one. */
  pinReady: boolean;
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

export const PrivacyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hasPin, setHasPin] = useState<boolean>(false);
  const [pinReady, setPinReady] = useState<boolean>(false);
  const [isLocked, setIsLocked] = useState<boolean>(true);
  const [isPinModalOpen, setIsPinModalOpen] = useState<boolean>(false);
  const [pinModalMode, setPinModalMode] = useState<'enter' | 'create' | 'confirm'>('enter');
  const [tempNewPin, setTempNewPin] = useState<string>('');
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
  const authVersion = useRef(0);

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

    const unsub = onAuthStateChanged(auth, async (user) => {
      requestVersion.current += 1;
      const version = ++authVersion.current;
      setPinReady(false);
      if (user) {
        setUserId(user.uid);
        // A failed read is not "no PIN": offering to create one then overwrote the saved PIN.
        // Keep trying, and keep "Crear PIN" hidden, until the settings document answers.
        for (let attempt = 0; ; attempt++) {
          try {
            const snap = await getDoc(doc(db, 'settings', user.uid));
            if (version !== authVersion.current) return;
            const data = snap.exists() ? snap.data() : null;
            if (data?.pin_hash) {
              setHasPin(true);
              setMemoryPin(data.pin_hash);
              setMemorySalt(data.pin_salt || null);
            } else {
              setHasPin(false);
              setMemoryPin(null);
              setMemorySalt(null);
            }
            setPinReady(true);
            return;
          } catch (e) {
            console.error("Error fetching PIN settings", e);
            if (version !== authVersion.current) return;
            await new Promise(resolve => setTimeout(resolve, Math.min(30000, 1000 * 2 ** attempt)));
            if (version !== authVersion.current) return;
          }
        }
      } else {
        setUserId(null);
        setHasPin(false);
        setMemoryPin(null);
        setMemorySalt(null);
        sessionStorage.removeItem('flowt-security-pin');
        sessionStorage.removeItem('flowt-pin-salt');
        setIsLocked(true); // Ensure it's locked when logging out
      }
    });

    return () => { authVersion.current += 1; unsub(); };
  }, []);

  const lock = useCallback(() => {
    automaticAttempted.current = true;
    requestVersion.current += 1;
    unlocked.current = false;
    setIsLocked(true);
  }, []);

  const openUnlockModal = useCallback((callback?: (success: boolean) => void, options?: { pinOnly?: boolean }) => {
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
  }, [biometricEnabled, requestBiometric]);

  const showCreateModal = useCallback(() => {
    setPinModalMode('create');
    setTempNewPin('');
    setIsPinModalOpen(true);
    setPinCallback(null);
  }, []);

  const openCreateModal = useCallback(() => {
    // Still reading the saved PIN: creating one now would replace it.
    if (!pinReady) return;
    // Changing an existing PIN needs the current one (or the device unlock) first.
    if (hasPin && !unlocked.current) {
      openUnlockModal(success => { if (success) showCreateModal(); });
      return;
    }
    showCreateModal();
  }, [pinReady, hasPin, openUnlockModal, showCreateModal]);

  const closePinModal = useCallback(() => {
    setIsPinModalOpen(false);
    setTempNewPin('');
    setPinCallback(null);
  }, []);

  const setPin = useCallback(async (newPin: string) => {
    if (!userId) throw new PinSaveError('Inicia sesión para crear el PIN.');
    const ref = doc(db, 'settings', userId);
    if (!unlocked.current) {
      // First PIN while locked: make sure no other device saved one meanwhile, or this would replace it.
      const snap = await getDoc(ref);
      const saved = snap.exists() ? snap.data() : null;
      if (saved?.pin_hash) {
        setHasPin(true);
        setMemoryPin(saved.pin_hash);
        setMemorySalt(saved.pin_salt || null);
        setTempNewPin('');
        setPinModalMode('enter');
        throw new PinSaveError('Ya tienes un PIN guardado. Introdúcelo para entrar.');
      }
    }

    const salt = generateSalt();
    const hashedPin = await hashPinPBKDF2(newPin, salt);

    // Save first: a PIN that only lives in this tab came back as the old one on the next visit.
    try {
      await setDoc(ref, { pin_hash: hashedPin, pin_salt: salt }, { merge: true });
    } catch (e) {
      console.error("Error saving PIN to DB", e);
      throw new PinSaveError('No se pudo guardar el PIN. Inténtalo de nuevo.');
    }

    setMemoryPin(hashedPin);
    setMemorySalt(salt);
    sessionStorage.setItem('flowt-security-pin', hashedPin);
    sessionStorage.setItem('flowt-pin-salt', salt);
    localStorage.removeItem('flowt-security-pin');

    setHasPin(true);
    unlocked.current = true;
    setIsLocked(false);
    setIsPinModalOpen(false);
    setTempNewPin('');
  }, [userId]);

  const removePin = useCallback(async () => {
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
  }, [userId, removePin]);

  const verifyAndUnlock = useCallback(async (pin: string): Promise<boolean> => {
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
        pinReady,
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
