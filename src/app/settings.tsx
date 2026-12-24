import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Switch, View } from 'react-native';
import DeviceHealth, { type MemoryInfo, type ThermalState } from '../../modules/device-health';
import { SPEED_MAX, SPEED_MIN } from '../core/dsp';
import { LLMS } from '../core/models';
import { confirmDelete } from '../ui/confirm';
import { useApp, useObservable } from '../ui/hooks';
import { Button, Choice, Panel, Row, Screen, Stepper, T } from '../ui/kit';
import { C } from '../ui/theme';

const MOTION = [
  { value: 'system', label: 'Sisteme uy' },
  { value: 'on', label: 'Azalt' },
  { value: 'off', label: 'Tam hareket' },
] as const;

export default function SettingsScreen() {
  const app = useApp();
  const { prefs, setPrefs, assistant, store } = app;
  const p = useObservable(prefs);
  const [done, setDone] = useState<string | null>(null);

  const wipe = async () => {
    await assistant.newConversation();
    await store.wipe();
    setDone('Tüm konuşma, not, görev, tercih ve işlem kayıtları silindi. Kurulu hatırlatıcılar Hafıza ekranından ayrıca iptal edilir.');
  };
  return (
    <Screen title="Ayarlar">
      <Panel>
        <T kind="label">Ses</T>
        <Toggle label="Yanıtları seslendir" value={p.voiceReplies} onChange={(voiceReplies) => void setPrefs({ voiceReplies })} />
        <Stepper label="Konuşma hızı" value={p.speed} min={SPEED_MIN} max={SPEED_MAX} step={0.1} format={(v) => `${v.toFixed(1)}×`} onChange={(speed) => void setPrefs({ speed })} />
        <Stepper label="Metalik efekt" value={p.intensity} min={0} max={1} step={0.1} format={(v) => `%${Math.round(v * 100)}`} onChange={(intensity) => void setPrefs({ intensity })} />
        <Row>
          <Button label="Sesi dene" onPress={() => void assistant.say('Ben KOR. Metalden bir sesim var, ama yetkim yok. Bu ayrımı unutmayalım.')} />
          <Button label="Durdur" onPress={() => void assistant.stop()} />
        </Row>
      </Panel>
      <Panel>
        <T kind="label">Hareket</T>
        <Choice label="Hareket" options={MOTION} value={p.reduceMotion} onChange={(reduceMotion) => void setPrefs({ reduceMotion })} />
      </Panel>
      <Panel>
        <T kind="label">Gizlilik</T>
        <Toggle label="Konuşmaları ve işlem kayıtlarını sakla" value={p.saveHistory} onChange={(saveHistory) => void setPrefs({ saveHistory })} />
        <T kind="dim">
          Kayıtlar yalnızca bu cihazdaki veritabanında durur. Kart, kimlik ve IBAN numaraları ile parolalar tanınırsa yazılmadan önce gizlenir; tanıma her biçimi yakalayamaz.
        </T>
        <Row><Button label="Tüm kayıtları sil" kind="danger" onPress={() => confirmDelete('Tüm kişisel kayıtlar', () => void wipe())} /></Row>
        {done && <T accessibilityLiveRegion="polite">{done}</T>}
      </Panel>
      <Diagnostics />
    </Screen>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12 }}>
      <T style={{ flex: 1 }}>{label}</T>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: C.redDeep, false: C.line }} thumbColor={C.text} />
    </View>
  );
}

const THERMAL: Record<ThermalState, string> = { nominal: 'normal', fair: 'ılık', serious: 'yüksek', critical: 'kritik', unknown: 'bilinmiyor' };

/** Fiziksel cihaz ölçümü için; ekran açıkken iki saniyede bir okur. */
function Diagnostics() {
  const { llm } = useApp();
  const [sample, setSample] = useState<{ memory: MemoryInfo; thermal: ThermalState; peak: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      const read = async () => {
        const [memory, thermal] = await Promise.all([DeviceHealth.getMemoryAsync(), DeviceHealth.getThermalStateAsync()]);
        if (live) setSample((s) => ({ memory, thermal, peak: Math.max(s?.peak ?? 0, memory.processBytes) }));
      };
      const safe = () => void read().catch(() => live && setSample(null));
      safe();
      const timer = setInterval(safe, 2000);
      return () => {
        live = false;
        clearInterval(timer);
      };
    }, [])
  );
  const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
  const { active, fallback, lastTokensPerSecond } = llm.status;
  return (
    <Panel>
      <T kind="label">Tanılama</T>
      <T>{`Yüklü model: ${LLMS.find((m) => m.id === active)?.label ?? 'yok'}`}</T>
      {fallback && <T style={{ color: C.amber }}>{fallback}</T>}
      <T>{`Son üretim hızı: ${lastTokensPerSecond ? `${lastTokensPerSecond.toFixed(1)} belirteç/sn` : 'ölçülmedi'}`}</T>
      {sample && (
        <>
          <T>{`Uygulama belleği: ${mb(sample.memory.processBytes)} (en yüksek ${mb(sample.peak)})`}</T>
          <T>{`Kullanılabilir bellek: ${mb(sample.memory.availableBytes)}${sample.memory.low ? ' — düşük' : ''}`}</T>
          <T>{`Isı durumu: ${THERMAL[sample.thermal]}`}</T>
        </>
      )}
    </Panel>
  );
}
