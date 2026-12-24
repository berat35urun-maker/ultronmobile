import { Tabs } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getApp, type App } from '../services/app';
import { AppProvider } from '../ui/hooks';
import { Icon } from '../ui/icons';
import { Button, T } from '../ui/kit';
import { C } from '../ui/theme';

void SplashScreen.preventAutoHideAsync();

const TABS = [
  { name: 'index', title: 'KOR', icon: 'core' },
  { name: 'history', title: 'Geçmiş', icon: 'history' },
  { name: 'memory', title: 'Hafıza', icon: 'memory' },
  { name: 'models', title: 'Modeller', icon: 'models' },
  { name: 'settings', title: 'Ayarlar', icon: 'settings' },
] as const;

export default function Layout() {
  const insets = useSafeAreaInsets();
  const [app, setApp] = useState<App | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    getApp()
      .then(setApp, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => SplashScreen.hide());
  }, [attempt]);

  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: 24, gap: 16 }}>
        <T kind="title">Başlatılamadı</T>
        <T>{error}</T>
        <Button label="Yeniden dene" kind="primary" onPress={() => { setError(null); setAttempt((n) => n + 1); }} />
      </View>
    );
  }
  if (!app) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <AppProvider value={app}>
      <StatusBar style="light" />
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: C.bg },
          tabBarActiveTintColor: C.red,
          tabBarInactiveTintColor: C.dim,
          tabBarStyle: { backgroundColor: C.panel, borderTopColor: C.line, height: 58 + insets.bottom },
          tabBarLabelStyle: { fontSize: 11, lineHeight: 17 },
          tabBarHideOnKeyboard: true,
        }}
      >
        {TABS.map((tab) => (
          <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title, tabBarIcon: ({ color }) => <Icon name={tab.icon} color={String(color)} /> }} />
        ))}
      </Tabs>
    </AppProvider>
  );
}
