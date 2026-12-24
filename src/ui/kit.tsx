import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, R } from './theme';

export function T({ kind = 'body', style, ...rest }: TextProps & { kind?: 'body' | 'dim' | 'title' | 'label' }) {
  return <Text {...rest} style={[t[kind], style]} accessibilityRole={kind === 'title' ? 'header' : rest.accessibilityRole} />;
}

export function Screen({ title, children }: PropsWithChildren<{ title: string }>) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={[s.screen, { paddingTop: insets.top + 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <View style={s.column}>
        <T kind="title">{title}</T>
        {children}
      </View>
    </ScrollView>
  );
}

export function Panel({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[s.panel, style]}>{children}</View>;
}

export function Button(props: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  hint?: string;
  textStyle?: StyleProp<TextStyle>;
}) {
  const { label, onPress, kind = 'ghost', disabled, hint } = props;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [s.button, kind === 'primary' && s.primary, kind === 'danger' && s.danger, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
    >
      <Text style={[s.buttonText, kind === 'danger' && { color: C.red }, props.textStyle]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[s.row, style]}>{children}</View>;
}

export function Choice<V extends string>({ label, options, value, onChange }: { label: string; options: readonly { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={s.choices}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ checked: on }}
            style={[s.choice, on && s.choiceOn]}
          >
            <Text style={[s.buttonText, !on && { color: C.dim }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Artır/azalt denetimi; ekran okuyucuda "ayarlanabilir" olarak çalışır. */
export function Stepper(props: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  const { label, value, min, max, step, format, onChange } = props;
  const move = (d: number) => onChange(Math.round(Math.min(max, Math.max(min, value + d * step)) * 100) / 100);
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: format(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => move(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={s.between}
    >
      <T style={{ flex: 1 }}>{label}</T>
      <Button label="−" onPress={() => move(-1)} disabled={value <= min} />
      <T style={s.value}>{format(value)}</T>
      <Button label="+" onPress={() => move(1)} disabled={value >= max} />
    </View>
  );
}

export function Progress({ fraction, label }: { fraction: number; label: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: percent }} style={{ gap: 6 }}>
      <T kind="dim">{`${label} · %${percent}`}</T>
      <View style={s.track}>
        <View style={[s.fill, { width: `${percent}%` }]} />
      </View>
    </View>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <T kind="dim" style={{ paddingVertical: 12 }}>{children}</T>;
}

const t = StyleSheet.create({
  body: { color: C.text, fontSize: 16, lineHeight: 23 },
  dim: { color: C.dim, fontSize: 14, lineHeight: 20 },
  title: { color: C.text, fontSize: 26, fontWeight: '700', letterSpacing: 0.3 },
  label: { color: C.text, fontSize: 17, fontWeight: '600' },
});
const s = StyleSheet.create({
  screen: { paddingBottom: 32, alignItems: 'center' },
  column: { width: '100%', maxWidth: 720, gap: 14 },
  panel: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: R, padding: 14, gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  value: { minWidth: 56, textAlign: 'center', fontVariant: ['tabular-nums'] },
  button: { minHeight: 48, minWidth: 48, paddingHorizontal: 14, paddingVertical: 10, borderRadius: R, borderWidth: 1, borderColor: C.line, backgroundColor: C.panelHi, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: C.redDeep, borderColor: C.red },
  danger: { borderColor: C.redDeep, backgroundColor: 'transparent' },
  buttonText: { color: C.text, fontSize: 15, fontWeight: '600' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: R, borderWidth: 1, borderColor: C.line },
  choiceOn: { borderColor: C.red, backgroundColor: C.panelHi },
  track: { height: 6, backgroundColor: C.panelHi, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: C.red },
});
