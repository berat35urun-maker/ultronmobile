import { assess, backendFor, LLMS, loadOrder, recommendLlm, recommendStt, type DeviceProfile } from '../src/core/models';

const device = (p: Partial<DeviceProfile> = {}): DeviceProfile => ({
  platform: 'android', totalRamGb: 7.4, freeRamMb: 3500, freeDiskMb: 20000, archs: ['arm64-v8a'], isSimulator: false, ...p,
});
const [q4, q17, q06] = LLMS as [any, any, any];

test('öneri belleğe göre değişir, 4B kendiliğinden seçilmez', () => {
  expect(recommendLlm(device({ totalRamGb: 15 }), [])?.id).toBe('qwen3-1.7b');
  expect(recommendLlm(device(), [])?.id).toBe('qwen3-1.7b');
  expect(recommendLlm(device({ totalRamGb: 5.5 }), [])?.id).toBe('qwen3-0.6b');
  expect(recommendLlm(device({ totalRamGb: 2.8 }), [])).toBeNull();
});
test('engelleme nedenleri', () => {
  const o = { downloaded: false };
  expect(assess(q06, device({ archs: ['armeabi-v7a'] }), o).reason).toBe('arch');
  expect(assess(q06, device({ archs: [] }), o).reason).toBe('arch');
  expect(assess(q4, device(), o).reason).toBe('ram');
  expect(assess(q17, device({ freeDiskMb: 1000 }), o).reason).toBe('disk');
  expect(assess(q17, device(), { ...o, blocked: ['qwen3-1.7b'] }).reason).toBe('crashed');
  expect(assess(q17, device({ freeRamMb: 1000 }), { downloaded: true, forLoad: true }).reason).toBe('free-ram');
});
test('boş bellek azsa indirilmiş küçük modele düşer', () => {
  const order = loadOrder('qwen3-1.7b', device({ freeRamMb: 1200 }), ['qwen3-1.7b', 'qwen3-0.6b'], []);
  expect(order.map((v) => [v.spec.id, v.ok])).toEqual([['qwen3-1.7b', false], ['qwen3-0.6b', true]]);
});
test('arka uç ve ses tanıma seçimi', () => {
  expect(backendFor({ platform: 'ios', isSimulator: false })).toBe('mlx');
  expect(backendFor({ platform: 'ios', isSimulator: true })).toBe('xnnpack');
  expect(recommendStt(7.4).id).toBe('whisper-small');
  expect(recommendStt(3.7).id).toBe('whisper-base');
});
