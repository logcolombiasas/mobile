import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { colors } from '../theme/colors';
import { Button, TextField } from './ui';

/** Menú de la cuenta: ingreso con huella / Face ID y cerrar sesión. */
export function AccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { state, biometric, enableBiometricLogin, disableBiometricLogin, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [askPassword, setAskPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const email = state.status === 'signedIn' ? state.email : '';
  const { support, settings } = biometric;
  const enabled = settings.enabled && settings.email === email;

  const close = () => {
    setAskPassword(false);
    setPassword('');
    setMessage('');
    onClose();
  };

  const enable = async () => {
    setBusy(true);
    const ok = await enableBiometricLogin(password);
    setBusy(false);
    setPassword('');
    setAskPassword(false);
    setMessage(ok ? `Ingreso con ${support.label} activado.` : 'No se pudo activar. Intenta de nuevo.');
  };

  const disable = async () => {
    setBusy(true);
    await disableBiometricLogin();
    setBusy(false);
    setMessage(`Ingreso con ${support.label} desactivado.`);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable style={styles.sheet}>
          <Text style={styles.title}>👤 Mi cuenta</Text>
          <Text style={styles.email}>{email}</Text>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{support.icon} Ingreso con {support.label}</Text>
            {!support.available ? (
              <Text style={styles.text}>
                Este teléfono no tiene {support.label} configurada. Actívala en los ajustes del teléfono para usarla.
              </Text>
            ) : enabled ? (
              <>
                <Text style={styles.text}>Activado: entras a la app con tu {support.label}.</Text>
                <Button title="Desactivar" variant="secondary" onPress={disable} loading={busy} />
              </>
            ) : askPassword ? (
              <>
                <TextField label="Confirma tu contraseña" secureTextEntry value={password} onChangeText={setPassword} />
                <Button title={`Activar ${support.label}`} onPress={enable} loading={busy} disabled={!password} />
              </>
            ) : (
              <>
                <Text style={styles.text}>Entra a la app sin escribir la contraseña.</Text>
                <Button title="Activar" onPress={() => setAskPassword(true)} />
              </>
            )}
            {!!message && <Text style={styles.message}>{message}</Text>}
          </View>

          <Button title="Cerrar sesión" variant="danger" onPress={() => { close(); signOut(); }} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.5)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, gap: 10 },
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  email: { color: colors.muted, marginBottom: 6 },
  section: { backgroundColor: '#f5f5f6', borderRadius: 14, padding: 14, gap: 8, marginBottom: 6 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  text: { fontSize: 13, color: colors.muted },
  message: { fontSize: 13, color: colors.success, fontWeight: '600' },
});
