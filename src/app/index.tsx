import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Linking, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TOOLS } from '../core/tools';
import type { AssistantState } from '../services/assistant';
import { Core } from '../ui/Core';
import { useApp, useObservable } from '../ui/hooks';
import { Icon, StopIcon } from '../ui/icons';
import { Button, Panel, Row, T } from '../ui/kit';
import { argLines, PHASE_LABEL, STEP_LABEL } from '../ui/labels';
import { C, R } from '../ui/theme';

export default function CoreScreen() {
  const { assistant } = useApp();
  const state = useObservable(assistant.state);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width > height && width >= 640;
  const fresh = state.messages.length === 0;
  const size = Math.round(wide ? Math.min(width * 0.34, height * 0.62, 420) : Math.min(width * (fresh ? 0.72 : 0.42), height * (fresh ? 0.4 : 0.22), 420));

  return (
    <KeyboardAvoidingView behavior="padding" style={[s.root, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }, wide && { flexDirection: 'row' }]}>
      <View style={[s.stage, wide && { flex: 1, justifyContent: 'center' }]}>
        <Core phase={state.phase} size={size} />
        <T kind="label" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{PHASE_LABEL[state.phase]}</T>
      </View>
      <View style={[{ flex: 1 }, wide && { flex: 1.4 }]}>
        <Conversation state={state} />
        <Composer state={state} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Conversation({ state }: { state: AssistantState }) {
  const { assistant } = useApp();
  const list = useRef<FlatList>(null);
  const { draft, messages, steps, approval, notice, phase } = state;
  const live = phase !== 'idle';
  return (
    <FlatList
      ref={list}
      style={{ flex: 1 }}
      contentContainerStyle={s.list}
      data={messages}
      keyExtractor={(m) => m.key}
      keyboardShouldPersistTaps="handled"
      onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
      ListHeaderComponent={
        messages.length ? (
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button label="Yeni konuşma" onPress={() => void assistant.newConversation()} />
          </Row>
        ) : undefined
      }
      ListEmptyComponent={live ? undefined : <Welcome />}
      renderItem={({ item }) => (
        <View style={[s.message, item.role === 'user' && s.mine]}>
          <T selectable accessibilityLabel={`${item.role === 'user' ? 'Siz' : 'KOR'}: ${item.content}`}>{item.content}</T>
        </View>
      )}
      ListFooterComponent={
        <View style={{ gap: 10 }}>
          {draft ? <View style={s.message}><T>{draft}</T></View> : null}
          {steps.length > 0 && (
            <Panel>
              <T kind="label">Görev adımları</T>
              {steps.map((step, i) => (
                <View key={i} accessible style={{ gap: 2 }}>
                  <T>{`${i + 1}. ${TOOLS[step.tool].label} — ${STEP_LABEL[step.status]}${step.attempts > 1 ? ` (${step.attempts}. deneme)` : ''}`}</T>
                  {step.message ? <T kind="dim">{step.message}</T> : null}
                </View>
              ))}
            </Panel>
          )}
          {approval && (
            <Panel style={{ borderColor: C.amber }}>
              <T kind="label" accessibilityLiveRegion="assertive">{`Onay gerekiyor: ${TOOLS[approval.tool].label}`}</T>
              {argLines(approval).map((l) => <T key={l}>{l}</T>)}
              <Row>
                <Button label="Onayla" kind="primary" onPress={() => assistant.resolveApproval(true)} />
                <Button label="Reddet" onPress={() => assistant.resolveApproval(false)} />
              </Row>
            </Panel>
          )}
          {notice && (
            <Panel style={{ borderColor: C.redDeep }}>
              <T accessibilityLiveRegion="assertive">{notice.text}</T>
              <Row>
                {notice.action === 'models' && <Button label="Modellere git" kind="primary" onPress={() => router.navigate('/models')} />}
                {notice.action === 'settings' && <Button label="Sistem ayarları" kind="primary" onPress={() => void Linking.openSettings()} />}
                <Button label="Kapat" onPress={() => assistant.dismissNotice()} />
              </Row>
            </Panel>
          )}
        </View>
      }
    />
  );
}

function Welcome() {
  const { assistant } = useApp();
  const samples = ['Sen kimsin?', '10 dakika sonra ocağı kapatmamı hatırlat', 'Not al: kapının yedek anahtarı komşuda'];
  return (
    <View style={{ gap: 10 }}>
      <T style={{ textAlign: 'center' }}>Sorun, not aldırın ya da hatırlatıcı kurdurun. Her şey bu cihazda kalır.</T>
      {samples.map((q) => <Button key={q} label={q} onPress={() => void assistant.send(q)} />)}
    </View>
  );
}

function Composer({ state }: { state: AssistantState }) {
  const { assistant } = useApp();
  const [text, setText] = useState('');
  const { phase } = state;
  const busy = phase !== 'idle';
  const send = () => {
    if (!text.trim()) return;
    setText('');
    void assistant.send(text);
  };
  return (
    <View style={s.composer}>
      {phase === 'listening' ? (
        <View style={{ flex: 1 }}>
          <Button label="Bitir ve gönder" kind="primary" onPress={() => assistant.finishListening()} hint="Kaydı bitirir ve yazıya çevirir" />
        </View>
      ) : (
        <TextInput
          style={s.input}
          value={text}
          onChangeText={setText}
          onSubmitEditing={send}
          submitBehavior="submit"
          returnKeyType="send"
          placeholder="Mesaj yazın"
          placeholderTextColor={C.dim}
          accessibilityLabel="Mesaj"
          multiline
          maxLength={2000}
          selectionColor={C.red}
        />
      )}
      {text.trim() && phase !== 'listening' ? (
        <Round label="Gönder" onPress={send}><Icon name="send" color={C.text} /></Round>
      ) : busy ? null : (
        <Round label="Konuş" onPress={() => void assistant.listen()}><Icon name="mic" color={C.text} /></Round>
      )}
      {busy && <Round label="Durdur" onPress={() => void assistant.stop()}><StopIcon color={C.red} /></Round>}
    </View>
  );
}

function Round({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.round, pressed && { opacity: 0.6 }]}>
      {children}
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  stage: { alignItems: 'center', paddingVertical: 8, gap: 4 },
  list: { padding: 16, gap: 10, width: '100%', maxWidth: 760, alignSelf: 'center' },
  message: { alignSelf: 'flex-start', maxWidth: '92%', paddingVertical: 10, paddingHorizontal: 14, backgroundColor: C.panel, borderRadius: R },
  mine: { alignSelf: 'flex-end', backgroundColor: '#2A1214' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.panel },
  input: { flex: 1, minHeight: 48, maxHeight: 140, color: C.text, fontSize: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: C.panelHi, borderRadius: R, borderWidth: 1, borderColor: C.line },
  round: { width: 48, height: 48, borderRadius: R, alignItems: 'center', justifyContent: 'center', backgroundColor: C.panelHi, borderWidth: 1, borderColor: C.line },
});
