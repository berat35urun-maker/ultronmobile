import { requireNativeModule } from 'expo';

export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical' | 'unknown';
export interface MemoryInfo {
  totalBytes: number;
  /** Android: sistemdeki boş bellek. iOS: sürecin sınırına kalan pay. */
  availableBytes: number;
  processBytes: number;
  low: boolean;
}
interface DeviceHealth {
  getMemoryAsync(): Promise<MemoryInfo>;
  getThermalStateAsync(): Promise<ThermalState>;
  /** Şema (file://) içermeyen mutlak yol alır. */
  sha256Async(path: string): Promise<string>;
  excludeFromBackupAsync(path: string): Promise<void>;
}
export default requireNativeModule<DeviceHealth>('DeviceHealth');
