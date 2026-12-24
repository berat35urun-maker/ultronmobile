import Svg, { Path, Polygon } from 'react-native-svg';

const PATHS = {
  core: 'M12 2 20.7 7v10L12 22 3.3 17V7Z M12 8l4 4-4 4-4-4Z',
  history: 'M4 5h16M4 12h16M4 19h10',
  memory: 'M5 4h14v16H5Z M9 4v16 M12 9h4 M12 13h4',
  models: 'M12 3v11 M8 10l4 4 4-4 M4 17v4h16v-4',
  settings: 'M4 7h9 M17 7h3 M13 4v6 M4 17h3 M11 17h9 M7 14v6',
  mic: 'M12 3l3 2v7l-3 2-3-2V5Z M5 11v2l7 5 7-5v-2 M12 18v3',
  send: 'M4 12 20 4l-5 16-4-6Z',
} as const;

export function Icon({ name, color, size = 24 }: { name: keyof typeof PATHS; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={PATHS[name]} stroke={color} strokeWidth={1.8} fill="none" strokeLinejoin="miter" />
    </Svg>
  );
}
export function StopIcon({ color, size = 24 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Polygon points="8,5 16,5 19,8 19,16 16,19 8,19 5,16 5,8" fill={color} />
    </Svg>
  );
}
