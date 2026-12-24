import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { Button, Panel, Row, T } from './kit';
import { C, R } from './theme';

/** Tek metinlik kayıtlar (not, görev, tercih, konuşma adı) için ortak düzenleyici. */
export function Editor({ label, initial = '', onSave, onCancel }: { label: string; initial?: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  return (
    <Panel style={{ borderColor: C.red }}>
      <T kind="label">{label}</T>
      <TextInput style={s.input} value={text} onChangeText={setText} multiline autoFocus maxLength={400} accessibilityLabel={label} selectionColor={C.red} />
      <Row>
        <Button label="Kaydet" kind="primary" disabled={!text.trim()} onPress={() => onSave(text.trim())} />
        <Button label="Vazgeç" onPress={onCancel} />
      </Row>
    </Panel>
  );
}
const s = StyleSheet.create({
  input: { minHeight: 72, color: C.text, fontSize: 16, padding: 12, textAlignVertical: 'top', backgroundColor: C.panelHi, borderRadius: R, borderWidth: 1, borderColor: C.line },
});
