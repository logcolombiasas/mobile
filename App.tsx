import 'react-native-get-random-values';
import './src/config/amplify';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { BiometricOffer } from './src/components/BiometricOffer';
import { LockScreen } from './src/screens/LockScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { ScannerScreen } from './src/screens/ScannerScreen';
import { UnauthorizedScreen } from './src/screens/UnauthorizedScreen';
import { colors } from './src/theme/colors';

function Root() {
  const { state, canScan, mode } = useAuth();

  if (state.status === 'loading') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryDark }}>
        <ActivityIndicator color="#fff" size="large" />
      </View>
    );
  }
  if (state.status === 'locked') return <LockScreen />;
  if (state.status !== 'signedIn') return <LoginScreen />;
  return (
    <>
      {!canScan || !mode ? <UnauthorizedScreen /> : <ScannerScreen mode={mode} />}
      <BiometricOffer />
    </>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        <Root />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
