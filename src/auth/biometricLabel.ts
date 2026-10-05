/** Textos de biometría según lo que soporte el dispositivo (lógica pura, sin módulos nativos). */

/** Mismos valores que AuthenticationType de expo-local-authentication */
export const FINGERPRINT = 1;
export const FACIAL_RECOGNITION = 2;
export const IRIS = 3;

export function biometricLabel(types: number[], platform: 'ios' | 'android' | string): string {
  const face = types.includes(FACIAL_RECOGNITION);
  const finger = types.includes(FINGERPRINT);
  if (platform === 'ios') return face ? 'Face ID' : 'Touch ID';
  if (finger && face) return 'huella o rostro';
  if (face) return 'reconocimiento facial';
  if (types.includes(IRIS)) return 'iris';
  return 'huella';
}

/** Ícono para el botón de ingreso */
export function biometricIcon(types: number[], platform: string): string {
  return platform === 'ios' && types.includes(FACIAL_RECOGNITION) ? '🙂' : '👆';
}
