import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { biometricIcon, biometricLabel } from './biometricLabel';

/**
 * Ingreso con huella / Face ID, al estilo de las apps de bancos.
 *
 * Las credenciales se guardan cifradas en el chip de seguridad del teléfono
 * (Android Keystore / iOS Keychain) con `requireAuthentication`: el sistema
 * operativo solo las entrega después de validar la huella o el rostro del dueño.
 * Si se agrega una huella nueva al teléfono, el sistema invalida el acceso guardado.
 */

const CREDENTIALS_KEY = 'sia.bio.credentials';
const SETTINGS_KEY = 'sia.bio.settings'; // { enabled, email, declined } — no es secreto

export interface BiometricSupport {
  available: boolean;
  label: string;
  icon: string;
}

export interface BiometricSettings {
  enabled: boolean;
  email?: string;
  /** El usuario dijo "Ahora no": no se vuelve a preguntar automáticamente */
  declined?: boolean;
}

export async function getBiometricSupport(): Promise<BiometricSupport> {
  try {
    const [hardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const secure = Platform.OS === 'android' ? SecureStore.canUseBiometricAuthentication() : true;
    return {
      available: hardware && enrolled && secure,
      label: biometricLabel(types, Platform.OS),
      icon: biometricIcon(types, Platform.OS),
    };
  } catch {
    return { available: false, label: 'huella', icon: '👆' };
  }
}

export async function getBiometricSettings(): Promise<BiometricSettings> {
  try {
    const raw = await SecureStore.getItemAsync(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : { enabled: false };
  } catch {
    return { enabled: false };
  }
}

async function saveSettings(settings: BiometricSettings) {
  await SecureStore.setItemAsync(SETTINGS_KEY, JSON.stringify(settings));
}

/** Guarda las credenciales protegidas con biometría (pide la huella/rostro para confirmar). */
export async function enableBiometrics(email: string, password: string, label: string): Promise<boolean> {
  try {
    await SecureStore.setItemAsync(CREDENTIALS_KEY, JSON.stringify({ email, password }), {
      requireAuthentication: true,
      authenticationPrompt: `Confirma con ${label} para activar el ingreso rápido`,
      keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
    });
    await saveSettings({ enabled: true, email });
    return true;
  } catch (error) {
    console.warn('No se pudo activar la biometría', error);
    return false;
  }
}

/**
 * Pide la huella/rostro y devuelve las credenciales guardadas.
 * Devuelve null si el usuario cancela; lanza BiometricInvalidatedError si el sistema
 * invalidó el acceso (huella nueva en el teléfono, se borró el bloqueo de pantalla…)
 * y BiometricTemporaryError ante fallos pasajeros (demasiados intentos, etc.).
 */
export class BiometricInvalidatedError extends Error {}
export class BiometricTemporaryError extends Error {}

export async function readBiometricCredentials(label: string): Promise<{ email: string; password: string } | null> {
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(CREDENTIALS_KEY, {
      requireAuthentication: true,
      authenticationPrompt: `Ingresa con ${label}`,
      keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
    });
  } catch (error: any) {
    const message = `${error?.message || error}`.toLowerCase();
    if (message.includes('cancel')) return null;
    // Android invalida la llave si se agrega/borra una huella o se quita el bloqueo de pantalla
    if (message.includes('invalidat') || message.includes('keypermanently') || message.includes('not found')) {
      throw new BiometricInvalidatedError(message);
    }
    // Bloqueo por intentos fallidos u otro error pasajero: no se desactiva la huella
    throw new BiometricTemporaryError(message);
  }
  // iOS no entrega el dato si cambiaron los rostros/huellas registrados
  if (!raw) throw new BiometricInvalidatedError('missing');
  return JSON.parse(raw);
}

/** Desbloquea la app (sesión abierta) con huella/rostro o, si falla, el PIN del teléfono. */
export async function unlockWithBiometrics(label: string): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: `Desbloquea SIA Placas con ${label}`,
    cancelLabel: 'Cancelar',
    disableDeviceFallback: false,
  });
  return result.success;
}

export async function disableBiometrics(options: { declined?: boolean } = {}) {
  try {
    await SecureStore.deleteItemAsync(CREDENTIALS_KEY);
  } catch {}
  await saveSettings({ enabled: false, declined: options.declined });
}

export async function declineBiometrics() {
  const settings = await getBiometricSettings();
  await saveSettings({ ...settings, enabled: false, declined: true });
}
