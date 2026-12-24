import * as Device from 'expo-device';
import { Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import DeviceHealth from '../../modules/device-health';
import type { DeviceProfile } from '../core/models';

export async function getDeviceProfile(): Promise<DeviceProfile> {
  const memory = await DeviceHealth.getMemoryAsync();
  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    totalRamGb: memory.totalBytes / 1024 ** 3,
    freeRamMb: memory.availableBytes > 0 ? memory.availableBytes / 1e6 : null,
    freeDiskMb: Paths.availableDiskSpace / 1e6,
    // iOS "arm64e" gibi değerler döndürebilir; boşsa mimari bilinmiyor demektir ve model yüklenmez.
    archs: Device.supportedCpuArchitectures ?? [],
    isSimulator: !Device.isDevice,
  };
}
