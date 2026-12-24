import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Polygon, RadialGradient, Stop } from 'react-native-svg';
import type { Phase } from '../services/assistant';
import { useApp, useReducedMotion } from './hooks';
import { C } from './theme';

const point = (r: number, deg: number) => `${(r * Math.cos((deg * Math.PI) / 180)).toFixed(2)},${(r * Math.sin((deg * Math.PI) / 180)).toFixed(2)}`;
const PLATES = Array.from({ length: 6 }, (_, i) => {
  const a = i * 60 - 90;
  return [point(330, a + 5), point(330, a + 55), point(236, a + 49), point(236, a + 11)].join(' ');
});
const BLADES = Array.from({ length: 3 }, (_, i) => {
  const a = i * 120 - 90;
  return [point(214, a), point(92, a + 34), point(58, a), point(92, a - 34)].join(' ');
});
const METAL = ['#3A3F48', '#2A2E35', '#1D2026', '#17191E', '#22262D', '#31363E'];
const VIEW = '-360 -360 720 720';
const square = (r: number) => [0, 90, 180, 270].map((d) => point(r, d)).join(' ');

/** Her durumun duruşu: hareket kapalıyken de durumlar biçimden ayırt edilir. */
const POSE: Record<Phase, { blades: number; turn: number; halo: number }> = {
  idle: { blades: 0.86, turn: 0, halo: 0.35 },
  listening: { blades: 1.2, turn: 0, halo: 0.7 },
  transcribing: { blades: 1.05, turn: 30, halo: 0.6 },
  loading: { blades: 0.7, turn: 30, halo: 0.45 },
  thinking: { blades: 1, turn: 60, halo: 0.75 },
  executing: { blades: 1.1, turn: 30, halo: 0.8 },
  'awaiting-approval': { blades: 0.75, turn: 60, halo: 0.6 },
  speaking: { blades: 1.05, turn: 0, halo: 0.85 },
};
// Hareket azaltma kararı burada uygulama ayarıyla birlikte veriliyor; reanimated ayrıca karışmasın.
const timing = (duration: number, easing = Easing.inOut(Easing.quad)) => ({ duration, easing, reduceMotion: ReduceMotion.Never });

export function Core({ phase, size }: { phase: Phase; size: number }) {
  const { assistant } = useApp();
  const reduced = useReducedMotion();
  const ring = useSharedValue(0);
  const blades = useSharedValue(0);
  const spread = useSharedValue(POSE.idle.blades);
  const halo = useSharedValue(POSE.idle.halo);
  const breath = useSharedValue(0);
  const level = useSharedValue(0);

  useEffect(() => {
    const pose = POSE[phase];
    [ring, blades, breath].forEach(cancelAnimation);
    const ease = timing(reduced ? 0 : 350);
    spread.set(withTiming(pose.blades, ease));
    halo.set(withTiming(pose.halo, ease));
    breath.set(0);
    if (reduced) {
      ring.set(0);
      blades.set(pose.turn);
      return;
    }
    const spin = (ms: number, dir = 1) => withRepeat(withTiming(360 * dir, timing(ms, Easing.linear)), -1, false, undefined, ReduceMotion.Never);
    ring.set(0);
    blades.set(0);
    if (phase === 'idle') breath.set(withRepeat(withTiming(1, timing(2600)), -1, true, undefined, ReduceMotion.Never));
    if (phase === 'awaiting-approval') breath.set(withRepeat(withTiming(1, timing(700)), -1, true, undefined, ReduceMotion.Never));
    if (phase === 'loading' || phase === 'transcribing') ring.set(spin(6000));
    if (phase === 'thinking') {
      ring.set(spin(9000));
      blades.set(spin(2600, -1));
    }
    if (phase === 'executing') {
      // Mekanik kilit: her adımda bir plaka boyu döner.
      ring.set(
        withRepeat(withSequence(withTiming(60, timing(260, Easing.out(Easing.back(1.4)))), withTiming(60, timing(340)), withTiming(0, timing(0))), -1, false, undefined, ReduceMotion.Never)
      );
    }
  }, [phase, reduced, ring, blades, spread, halo, breath]);

  useEffect(
    () => assistant.level.subscribe(() => level.set(withTiming(assistant.level.get().value, timing(70, Easing.linear)))),
    [assistant, level]
  );

  const haloStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, halo.get() + level.get() * 0.5 + breath.get() * 0.12),
    transform: [{ scale: reduced ? 1 : 0.9 + level.get() * 0.3 + breath.get() * 0.05 }],
  }));
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${ring.get()}deg` }] }));
  const bladeStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${blades.get()}deg` }, { scale: spread.get() + (reduced ? 0 : level.get() * 0.2) }],
  }));
  const heartStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + (reduced ? 0 : level.get() * 0.35 + breath.get() * 0.06) }] }));

  const energy = phase === 'awaiting-approval' ? C.amber : '#FF2A2A';
  const layer = [StyleSheet.absoluteFill];
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[layer, haloStyle]}>
        <Svg viewBox={VIEW} width={size} height={size}>
          <Defs>
            <RadialGradient id="halo" cx="0" cy="0" r="340" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={energy} stopOpacity="0.8" />
              <Stop offset="0.55" stopColor={energy} stopOpacity="0.22" />
              <Stop offset="1" stopColor={energy} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle r="340" fill="url(#halo)" />
        </Svg>
      </Animated.View>
      <Animated.View style={[layer, ringStyle]}>
        <Svg viewBox={VIEW} width={size} height={size}>
          {PLATES.map((p, i) => (
            <Polygon key={p} points={p} fill={METAL[i]} stroke="#4B515C" strokeWidth={3} />
          ))}
        </Svg>
      </Animated.View>
      <Animated.View style={[layer, bladeStyle]}>
        <Svg viewBox={VIEW} width={size} height={size}>
          <Defs>
            <LinearGradient id="blade" x1="0" y1="-214" x2="0" y2="120" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#FF5A3C" />
              <Stop offset="1" stopColor="#B3121A" />
            </LinearGradient>
          </Defs>
          {BLADES.map((p) => (
            <Polygon key={p} points={p} fill="url(#blade)" />
          ))}
        </Svg>
      </Animated.View>
      <Animated.View style={[layer, heartStyle]}>
        <Svg viewBox={VIEW} width={size} height={size}>
          <Polygon points={square(66)} fill="#FFD9CF" />
          <Polygon points={square(40)} fill={energy} />
        </Svg>
      </Animated.View>
    </View>
  );
}
