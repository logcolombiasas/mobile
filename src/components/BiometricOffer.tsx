import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { colors } from '../theme/colors';
import { Button } from './ui';

/** Después del primer ingreso con contraseña: ¿activar el ingreso con huella / Face ID? */
export function BiometricOffer() {
  const { biometricOffer, acceptBiometricOffer, declineBiometricOffer, biometric } = useAuth();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!biometricOffer && !failed) return null;
  const { label, icon } = biometric.support;

  const accept = async () => {
    setSaving(true);
    const ok = await acceptBiometricOffer();
    setSaving(false);
    if (!ok) setFailed(true);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={declineBiometricOffer}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.icon}>{icon}</Text>
          {failed ? (
            <>
              <Text style={styles.title}>No se pudo activar</Text>
              <Text style={styles.text}>Puedes intentarlo de nuevo desde el menú de tu cuenta (👤).</Text>
              <Button title="Entendido" onPress={() => setFailed(false)} />
            </>
          ) : (
            <>
              <Text style={styles.title}>¿Ingresar con {label}?</Text>
              <Text style={styles.text}>
                La próxima vez entrarás a SIA Placas con tu {label}, sin escribir la contraseña.
                Tus datos quedan cifrados en el chip de seguridad de este teléfono y solo se abren con tu {label}.
              </Text>
              <Button title={`Activar ${label}`} onPress={accept} loading={saving} />
              <Button title="Ahora no" variant="secondary" onPress={declineBiometricOffer} disabled={saving} />
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,.6)' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 22, gap: 10, borderTopWidth: 4, borderTopColor: colors.primary },
  icon: { fontSize: 46, textAlign: 'center' },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, textAlign: 'center' },
  text: { fontSize: 14, color: colors.muted, textAlign: 'center', marginBottom: 6 },
});
