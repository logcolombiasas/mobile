import { useEffect, useRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import { Button } from '../components/ui';
import { colors } from '../theme/colors';

/** Sesión abierta pero bloqueada: se desbloquea con huella/rostro (o el PIN del teléfono). */
export function LockScreen() {
  const { state, unlock, signOut, biometric } = useAuth();
  const email = state.status === 'locked' ? state.email : '';
  const prompted = useRef(false);

  useEffect(() => {
    if (!prompted.current) {
      prompted.current = true;
      unlock();
    }
  }, [unlock]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <Image source={require('../../assets/logo_dark.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.lock}>🔒</Text>
        <Text style={styles.title}>SIA Placas está bloqueada</Text>
        <Text style={styles.email}>{email}</Text>
        <Pressable style={styles.bioButton} onPress={unlock}>
          <Text style={styles.bioIcon}>{biometric.support.icon}</Text>
          <Text style={styles.bioText}>Desbloquear con {biometric.support.label}</Text>
        </Pressable>
        <Button title="Usar otra cuenta o contraseña" variant="secondary" onPress={signOut} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.primaryDark },
  content: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
  logo: { width: 220, height: 96, alignSelf: 'center', marginBottom: 12 },
  lock: { fontSize: 44, textAlign: 'center' },
  title: { color: '#fff', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  email: { color: '#cbd5e1', textAlign: 'center', marginBottom: 12 },
  bioButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
    height: 56, borderRadius: 14, backgroundColor: colors.primary,
  },
  bioIcon: { fontSize: 26 },
  bioText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
