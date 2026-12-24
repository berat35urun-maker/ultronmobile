import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { formatDateTr } from '../core/time';
import { confirmDelete } from '../ui/confirm';
import { Editor } from '../ui/Editor';
import { useApp, useLoad, useObservable } from '../ui/hooks';
import { Button, Empty, Panel, Row, Screen, T } from '../ui/kit';

export default function HistoryScreen() {
  const { store, assistant } = useApp();
  const { conversationId } = useObservable(assistant.state);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<number | null>(null);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useFocusEffect(refresh);
  const { data, error } = useLoad(() => store.listConversations(), [revision]);

  const remove = async (id: number) => {
    if (id === conversationId) await assistant.newConversation();
    await store.deleteConversation(id);
    refresh();
  };
  return (
    <Screen title="Geçmiş">
      {error && <T>{error}</T>}
      {data?.length === 0 && <Empty>Henüz kayıtlı konuşma yok.</Empty>}
      {data?.map((c) =>
        editing === c.id ? (
          <Editor
            key={c.id}
            label="Konuşma adı"
            initial={c.title}
            onCancel={() => setEditing(null)}
            onSave={(title) => void store.renameConversation(c.id, title).then(() => { setEditing(null); refresh(); })}
          />
        ) : (
          <Panel key={c.id}>
            <T kind="label">{c.title}</T>
            <T kind="dim">{`${formatDateTr(new Date(c.updated_at))} · ${c.count ?? 0} mesaj`}</T>
            <Row>
              <Button label="Aç" kind="primary" onPress={() => void assistant.openConversation(c.id).then(() => router.navigate('/'))} />
              <Button label="Yeniden adlandır" onPress={() => setEditing(c.id)} />
              <Button label="Sil" kind="danger" onPress={() => confirmDelete('Bu konuşma', () => void remove(c.id))} />
            </Row>
          </Panel>
        )
      )}
    </Screen>
  );
}
