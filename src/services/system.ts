import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import type { Reminder, ReminderPort } from './assistant';
import type { System } from './toolHandlers';

const CHANNEL = 'hatirlaticilar';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export const system: System = {
  platform: Platform.OS === 'ios' ? 'ios' : 'android',
  now: () => new Date(),
  async scheduleNotification(title, body, at) {
    if (Platform.OS === 'android') {
      // Android 13+ izin penceresi ancak kanal varken açılır.
      await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Hatırlatıcılar', importance: AndroidImportance.HIGH });
    }
    const permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted) return null;
    return Notifications.scheduleNotificationAsync({
      content: { title, body, sound: true, data: { kind: 'reminder', text: title, at: at.getTime() } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
    });
  },
  async isNotificationScheduled(id) {
    return (await Notifications.getAllScheduledNotificationsAsync()).some((n) => n.identifier === id);
  },
  canOpen: (url) => Linking.canOpenURL(url),
  open: async (url) => {
    await Linking.openURL(url);
  },
  openOwnSettings: () => Linking.openSettings(),
};

export const reminders: ReminderPort & { cancel(id: string): Promise<void> } = {
  async pending() {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    return all
      .filter((n) => n.content.data?.kind === 'reminder')
      .map((n): Reminder => ({ id: n.identifier, text: String(n.content.data?.text ?? n.content.title ?? ''), at: Number(n.content.data?.at) }))
      .sort((a, b) => a.at - b.at);
  },
  cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
};
