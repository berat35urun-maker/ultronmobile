import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import { assess, backendFor, LLMS, REASON_TEXT, recommendLlm, recommendStt, STTS, TTS } from '../core/models';
import { getDeviceProfile } from '../services/device';
import { packBytes, type PackId } from '../services/packs';
import { confirmDelete } from '../ui/confirm';
import { useApp, useLoad, useObservable } from '../ui/hooks';
import { Button, Panel, Progress, Row, Screen, T } from '../ui/kit';
import { C } from '../ui/theme';

const mb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);
const STAGE = { download: 'İndiriliyor', verify: 'Bütünlük doğrulanıyor', extract: 'Açılıyor' } as const;
const ADVICE: Record<string, string> = {
  'qwen3-0.6b': 'En hafif seçenek. Komutlar için yeterli; sohbette Türkçesi zayıf ve bilgileri sık sık yanlış.',
  'qwen3-1.7b': 'Dengeli seçenek. Yine de bilgi hataları yapabilir.',
  'qwen3-4b': 'En iyi Türkçe; yüksek bellek, pil ve ısı maliyeti.',
};

export default function ModelsScreen() {
  const { packs, llm, stt, assistant, installer, prefs, setPrefs } = useApp();
  const chosen = useObservable(prefs);
  const install = useObservable(installer.state);
  const [visit, setVisit] = useState(0);
  const refresh = useCallback(() => setVisit((n) => n + 1), []);
  useFocusEffect(refresh);
  // Yerel kod çalışırken model serbest bırakılırsa süreç çöker; önce süren iş durur.
  const remove = async (id: PackId) => {
    await assistant.stop();
    llm.unload();
    stt.unload();
    await installer.remove(id);
  };
  const { data, error } = useLoad(async () => {
    const device = await getDeviceProfile();
    const backend = backendFor(device);
    return { device, backend, installed: await packs.installed(backend), blocked: await llm.blocked() };
  }, [visit, install.revision]);

  if (!data) return <Screen title="Modeller"><T>{error ?? 'Cihaz inceleniyor…'}</T></Screen>;
  const { device, backend, installed, blocked } = data;
  const busy = install.queue.length > 0;
  const suggestedLlm = recommendLlm(device, installed as never[], blocked);
  const suggestedStt = recommendStt(device.totalRamGb);
  const bundle: PackId[] = [TTS.id, suggestedStt.id, ...(suggestedLlm ? [suggestedLlm.id] : [])].filter((id) => !installed.includes(id));
  const activeStt = STTS.find((m) => installed.includes(m.id) && m.id === chosen.stt)?.id ?? STTS.find((m) => installed.includes(m.id))?.id;

  const actions = (id: PackId, options: { selected?: boolean; onSelect?: () => void; blocked?: boolean }) =>
    install.queue[0] === id ? (
      <>
        <Progress fraction={install.progress?.fraction ?? 0} label={install.progress ? STAGE[install.progress.stage] : 'Hazırlanıyor'} />
        <Row><Button label="İndirmeyi durdur" onPress={() => installer.cancel()} /></Row>
      </>
    ) : (
      <Row>
        {installed.includes(id) ? (
          <>
            {options.onSelect && <Button label={options.selected ? 'Kullanılıyor' : 'Kullan'} kind={options.selected ? 'ghost' : 'primary'} disabled={options.selected} onPress={options.onSelect} />}
            <Button label="Sil" kind="danger" disabled={busy} onPress={() => confirmDelete('Model dosyaları', () => void remove(id))} />
          </>
        ) : (
          <Button label={install.queue.includes(id) ? 'Sırada' : `İndir (${mb(packBytes(id, backend))})`} disabled={options.blocked || busy} onPress={() => void installer.install([id])} />
        )}
      </Row>
    );
  const license = (name: string, url: string) => (
    <T kind="dim" accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={{ textDecorationLine: 'underline' }}>{`Lisans: ${name}`}</T>
  );

  return (
    <Screen title="Modeller">
      <T kind="dim">{`Cihaz: ${device.totalRamGb.toFixed(1)} GB bellek · ${mb(device.freeDiskMb * 1e6)} boş alan · ${device.archs[0] ?? 'mimari bilinmiyor'}`}</T>
      {install.error && <Panel style={{ borderColor: C.redDeep }}><T accessibilityLiveRegion="assertive">{install.error}</T></Panel>}
      {bundle.length > 0 && !busy && (
        <Panel style={{ borderColor: C.red }}>
          <T kind="label">Önerilen kurulum</T>
          <T>{`Bu cihaza uygun dil, ses tanıma ve konuşma modelleri. Toplam ${mb(bundle.reduce((n, id) => n + packBytes(id, backend), 0))}. Wi-Fi önerilir; kurulumdan sonra internet gerekmez.`}</T>
          <Row><Button label="Önerileni kur" kind="primary" onPress={() => void installer.install(bundle)} /></Row>
        </Panel>
      )}

      <T kind="label">Dil modeli</T>
      {LLMS.map((spec) => {
        const verdict = assess(spec, device, { downloaded: installed.includes(spec.id), blocked });
        const selected = (chosen.llm ?? suggestedLlm?.id) === spec.id;
        return (
          <Panel key={spec.id}>
            <T kind="label">{`${spec.label}${spec.id === suggestedLlm?.id ? ' · önerilen' : ''}`}</T>
            <T kind="dim">{ADVICE[spec.id]}</T>
            {!verdict.ok && <T style={{ color: C.amber }}>{REASON_TEXT[verdict.reason!]}</T>}
            {verdict.reason === 'crashed' && <Row><Button label="Yeniden izin ver" onPress={() => void llm.unblock(spec.id).then(refresh)} /></Row>}
            {license(spec.license, spec.licenseUrl)}
            {(verdict.ok || installed.includes(spec.id)) &&
              actions(spec.id, { selected, onSelect: verdict.ok ? () => void setPrefs({ llm: spec.id }) : undefined })}
          </Panel>
        );
      })}

      <T kind="label">Ses tanıma</T>
      {STTS.map((spec) => {
        const fits = device.totalRamGb >= spec.minRamGb;
        return (
          <Panel key={spec.id}>
            <T kind="label">{`${spec.label}${spec.id === suggestedStt.id ? ' · önerilen' : ''}`}</T>
            {!fits && <T style={{ color: C.amber }}>{REASON_TEXT.ram}</T>}
            {license('Apache-2.0', 'https://huggingface.co/openai/whisper-small')}
            {(fits || installed.includes(spec.id)) && actions(spec.id, { selected: activeStt === spec.id, onSelect: () => void setPrefs({ stt: spec.id }) })}
          </Panel>
        );
      })}

      <T kind="label">Konuşma</T>
      <Panel>
        <T kind="label">{TTS.label}</T>
        <T kind="dim">Metalik ton, bu sese uygulama içinde eklenen efektlerle oluşur.</T>
        {license(TTS.license, TTS.licenseUrl)}
        {actions(TTS.id, {})}
      </Panel>
    </Screen>
  );
}
