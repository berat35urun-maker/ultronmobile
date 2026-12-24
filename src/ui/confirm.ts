import { Alert } from 'react-native';

export function confirmDelete(what: string, onConfirm: () => void): void {
  Alert.alert('Silinsin mi?', `${what} kalıcı olarak silinecek.`, [
    { text: 'Vazgeç', style: 'cancel' },
    { text: 'Sil', style: 'destructive', onPress: onConfirm },
  ]);
}
