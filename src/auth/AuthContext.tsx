import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Hub } from 'aws-amplify/utils';
import {
  confirmSignIn,
  fetchAuthSession,
  getCurrentUser,
  signIn as amplifySignIn,
  signOut as amplifySignOut,
} from 'aws-amplify/auth';
import {
  BiometricInvalidatedError,
  BiometricSettings,
  BiometricSupport,
  declineBiometrics,
  disableBiometrics,
  enableBiometrics,
  getBiometricSettings,
  getBiometricSupport,
  readBiometricCredentials,
  unlockWithBiometrics,
} from './biometrics';

/** Roles que escanean con el celular en la calle */
export const MOBILE_GROUPS = ['operario', 'admin'];
/** Cuentas de dispositivos fijos (celular/cámara instalada en un parqueadero) */
export const FIXED_GROUPS = ['camara'];

/** Si la app estuvo en segundo plano más de esto, se bloquea y pide huella al volver */
const LOCK_AFTER_BACKGROUND_MS = 5 * 60_000;

export type ScanMode = 'movil' | 'fija';

type AuthState =
  | { status: 'loading' }
  /** manual: el usuario cerró sesión a propósito (no pedir la huella automáticamente) */
  | { status: 'signedOut'; manual?: boolean }
  | { status: 'newPasswordRequired' }
  /** Sesión abierta pero bloqueada: se desbloquea con huella/rostro */
  | { status: 'locked'; email: string; groups: string[] }
  | { status: 'signedIn'; email: string; groups: string[] };

interface AuthContextValue {
  state: AuthState;
  canScan: boolean;
  /** 'movil' para operarios, 'fija' para cuentas de cámara fija */
  mode: ScanMode | null;
  biometric: { support: BiometricSupport; settings: BiometricSettings };
  /** Después de ingresar con contraseña: preguntar si se activa el ingreso con huella */
  biometricOffer: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithBiometrics: () => Promise<void>;
  confirmNewPassword: (password: string) => Promise<void>;
  unlock: () => Promise<void>;
  acceptBiometricOffer: () => Promise<boolean>;
  declineBiometricOffer: () => Promise<void>;
  enableBiometricLogin: (password: string) => Promise<boolean>;
  disableBiometricLogin: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function translateAuthError(error: any): string {
  const name = error?.name || '';
  if (name === 'NotAuthorizedException') return 'Correo o contraseña incorrectos.';
  if (name === 'UserNotFoundException') return 'El usuario no existe. Solicítalo al administrador.';
  if (name === 'InvalidPasswordException') return 'La contraseña no cumple la política: mínimo 8 caracteres, mayúsculas, minúsculas, números y símbolos.';
  if (name === 'LimitExceededException' || name === 'TooManyRequestsException') return 'Demasiados intentos, espera unos minutos.';
  if (name === 'NetworkError' || /network/i.test(error?.message || '')) return 'Sin conexión a internet.';
  if (name === 'BiometricInvalidated') return error.message;
  return error?.message || 'Ocurrió un error inesperado.';
}

function biometricError(message: string) {
  const error = new Error(message);
  error.name = 'BiometricInvalidated';
  return error;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [support, setSupport] = useState<BiometricSupport>({ available: false, label: 'huella', icon: '👆' });
  const [settings, setSettings] = useState<BiometricSettings>({ enabled: false });
  const [biometricOffer, setBiometricOffer] = useState(false);
  // La contraseña solo se guarda en memoria mientras se decide si activar la huella
  const pendingCredentials = useRef<{ email: string; password: string } | null>(null);
  const backgroundSince = useRef<number | null>(null);

  const refreshBiometrics = useCallback(async () => {
    const [sup, set] = await Promise.all([getBiometricSupport(), getBiometricSettings()]);
    setSupport(sup);
    setSettings(set);
    return { sup, set };
  }, []);

  /** Lee la sesión guardada por Amplify. `lock`: bloquear si la huella está activa. */
  const loadSession = useCallback(async (lock: boolean) => {
    try {
      const user = await getCurrentUser();
      const session = await fetchAuthSession();
      const payload: any = session.tokens?.idToken?.payload ?? {};
      const email = user.signInDetails?.loginId || payload.email || user.username;
      const groups = payload['cognito:groups'] ?? [];
      const { sup, set } = await refreshBiometrics();
      setState({ status: lock && sup.available && set.enabled ? 'locked' : 'signedIn', email, groups });
    } catch {
      await refreshBiometrics();
      setState({ status: 'signedOut' });
    }
  }, [refreshBiometrics]);

  useEffect(() => {
    loadSession(true);
    const unsubscribe = Hub.listen('auth', ({ payload }) => {
      if (payload.event === 'signedOut' || payload.event === 'tokenRefresh_failure') {
        setState(prev => (prev.status === 'signedOut' ? prev : { status: 'signedOut' }));
      }
    });
    return unsubscribe;
  }, [loadSession]);

  // Bloquear al volver de segundo plano después de un rato (como las apps de bancos)
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') {
        backgroundSince.current = Date.now();
      } else if (next === 'active' && backgroundSince.current) {
        const away = Date.now() - backgroundSince.current;
        backgroundSince.current = null;
        setState(prev => (prev.status === 'signedIn' && settings.enabled && support.available && away > LOCK_AFTER_BACKGROUND_MS
          ? { ...prev, status: 'locked' } : prev));
      }
    });
    return () => sub.remove();
  }, [settings.enabled, support.available]);

  /** Tras un ingreso con contraseña exitoso, ofrece activar la huella si aplica */
  const afterPasswordLogin = useCallback(async (email: string, password: string) => {
    const { sup, set } = await refreshBiometrics();
    if (sup.available && !set.declined && !(set.enabled && set.email === email)) {
      pendingCredentials.current = { email, password };
      setBiometricOffer(true);
    }
  }, [refreshBiometrics]);

  const handleStep = useCallback(async (step: string, email: string, password: string) => {
    if (step === 'DONE') {
      await loadSession(false);
      await afterPasswordLogin(email, password);
      return;
    }
    if (step === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
      pendingCredentials.current = { email, password };
      setState({ status: 'newPasswordRequired' });
      return;
    }
    throw new Error(`Paso de autenticación no soportado: ${step}. Contacta al administrador.`);
  }, [loadSession, afterPasswordLogin]);

  const signIn = useCallback(async (email: string, password: string) => {
    const username = email.trim().toLowerCase();
    const { nextStep } = await amplifySignIn({ username, password });
    await handleStep(nextStep.signInStep, username, password);
  }, [handleStep]);

  const confirmNewPassword = useCallback(async (password: string) => {
    const email = pendingCredentials.current?.email ?? '';
    const { nextStep } = await confirmSignIn({ challengeResponse: password });
    await handleStep(nextStep.signInStep, email, password);
  }, [handleStep]);

  const signInWithBiometrics = useCallback(async () => {
    let credentials: { email: string; password: string } | null;
    try {
      credentials = await readBiometricCredentials(support.label);
    } catch (error) {
      if (error instanceof BiometricInvalidatedError) {
        await disableBiometrics();
        await refreshBiometrics();
        throw biometricError('El ingreso rápido se desactivó porque cambió la seguridad del teléfono (huellas o bloqueo de pantalla). Ingresa con tu contraseña para activarlo de nuevo.');
      }
      throw biometricError(`No se pudo verificar tu ${support.label}. Espera un momento e intenta de nuevo, o ingresa con tu contraseña.`);
    }
    if (!credentials) return; // el usuario canceló
    try {
      const { nextStep } = await amplifySignIn({ username: credentials.email, password: credentials.password });
      if (nextStep.signInStep !== 'DONE') {
        await handleStep(nextStep.signInStep, credentials.email, credentials.password);
        return;
      }
      await loadSession(false);
    } catch (error: any) {
      if (error?.name === 'NotAuthorizedException') {
        await disableBiometrics();
        await refreshBiometrics();
        throw biometricError('Tu contraseña cambió. Ingresa con la contraseña nueva para activar de nuevo el ingreso rápido.');
      }
      throw error;
    }
  }, [support.label, handleStep, loadSession, refreshBiometrics]);

  const unlock = useCallback(async () => {
    if (await unlockWithBiometrics(support.label)) {
      setState(prev => (prev.status === 'locked' ? { ...prev, status: 'signedIn' } : prev));
    }
  }, [support.label]);

  const acceptBiometricOffer = useCallback(async () => {
    const credentials = pendingCredentials.current;
    pendingCredentials.current = null;
    setBiometricOffer(false);
    if (!credentials) return false;
    const ok = await enableBiometrics(credentials.email, credentials.password, support.label);
    await refreshBiometrics();
    return ok;
  }, [support.label, refreshBiometrics]);

  const declineBiometricOffer = useCallback(async () => {
    pendingCredentials.current = null;
    setBiometricOffer(false);
    await declineBiometrics();
    await refreshBiometrics();
  }, [refreshBiometrics]);

  const enableBiometricLogin = useCallback(async (password: string) => {
    if (state.status !== 'signedIn') return false;
    const ok = await enableBiometrics(state.email, password, support.label);
    await refreshBiometrics();
    return ok;
  }, [state, support.label, refreshBiometrics]);

  const disableBiometricLogin = useCallback(async () => {
    await disableBiometrics({ declined: true });
    await refreshBiometrics();
  }, [refreshBiometrics]);

  const signOut = useCallback(async () => {
    // Las credenciales de la huella se conservan: el siguiente ingreso puede ser con huella
    pendingCredentials.current = null;
    setBiometricOffer(false);
    await amplifySignOut();
    setState({ status: 'signedOut', manual: true });
  }, []);

  const groups = state.status === 'signedIn' ? state.groups : [];
  const mode: ScanMode | null = groups.some(g => MOBILE_GROUPS.includes(g))
    ? 'movil'
    : groups.some(g => FIXED_GROUPS.includes(g)) ? 'fija' : null;

  const value = useMemo<AuthContextValue>(() => ({
    state,
    canScan: mode !== null,
    mode,
    biometric: { support, settings },
    biometricOffer,
    signIn,
    signInWithBiometrics,
    confirmNewPassword,
    unlock,
    acceptBiometricOffer,
    declineBiometricOffer,
    enableBiometricLogin,
    disableBiometricLogin,
    signOut,
  }), [state, mode, support, settings, biometricOffer, signIn, signInWithBiometrics, confirmNewPassword, unlock,
    acceptBiometricOffer, declineBiometricOffer, enableBiometricLogin, disableBiometricLogin, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
