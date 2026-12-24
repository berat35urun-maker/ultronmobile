import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import type { StepState } from '../core/executor';
import { formatDateTr } from '../core/time';
import { TOOLS } from '../core/tools';
import { reminders } from '../services/system';
import { confirmDelete } from '../ui/confirm';
import { Editor } from '../ui/Editor';
import { useApp, useLoad } from '../ui/hooks';
import { Button, Choice, Empty, Panel, Row, Screen, T } from '../ui/kit';
import { STEP_LABEL } from '../ui/labels';

const SECTIONS = [
  { value: 'notes', label: 'Notlar' },
  { value: 'tasks', label: 'Görevler' },
  { value: 'preferences', label: 'Tercihler' },
  { value: 'reminders', label: 'Hatırlatıcılar' },
  { value: 'runs', label: 'İşlem kayıtları' },
] as const;
type Section = (typeof SECTIONS)[number]['value'];
interface Item { id: number | string; text: string; detail: string; done?: boolean }

const EDITABLE: Partial<Record<Section, { one: string; add: string; empty: string }>> = {
  notes: { one: 'Not', add: 'Not ekle', empty: 'Hiç not yok.' },
  tasks: { one: 'Görev', add: 'Görev ekle', empty: 'Hiç görev yok.' },
  preferences: { one: 'Tercih', add: 'Tercih ekle', empty: 'Tercih yok. Örnek: "Bana Deniz diye hitap et."' },
};

export default function MemoryScreen() {
  const { store } = useApp();
  const [section, setSection] = useState<Section>('notes');
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useFocusEffect(refresh);

  const { data, error } = useLoad(async (): Promise<{ section: Section; items: Item[] }> => {
    const at = (ms: number) => formatDateTr(new Date(ms));
    switch (section) {
      case 'notes':
        return { section, items: (await store.listNotes()).map((n) => ({ id: n.id, text: n.body, detail: at(n.updated_at) })) };
      case 'tasks':
        return { section, items: (await store.listTasks()).map((t) => ({ id: t.id, text: t.title, done: !!t.done, detail: `${t.done ? 'Tamamlandı' : 'Açık'} · ${at(t.updated_at)}` })) };
      case 'preferences':
        return { section, items: (await store.listPreferences()).map((p) => ({ id: p.id, text: p.body, detail: at(p.updated_at) })) };
      case 'reminders':
        return { section, items: (await reminders.pending()).map((r) => ({ id: r.id, text: r.text, detail: at(r.at) })) };
      case 'runs':
        return {
          section,
          items: (await store.listToolRuns()).map((r) => ({
            id: r.id,
            text: r.request,
            detail: [
              at(r.created_at),
              ...(JSON.parse(r.report) as { steps: StepState[] }).steps.map((s) => `${TOOLS[s.tool]?.label ?? s.tool}: ${STEP_LABEL[s.status]}. ${s.message}`),
            ].join('\n'),
          })),
        };
    }
  }, [section, revision]);

  const act = (job: Promise<unknown>) =>
    void job.then(
      () => { setFailure(null); setEditing(null); refresh(); },
      (e: unknown) => setFailure(e instanceof Error ? e.message : String(e))
    );
  const save = (id: number | 'new', text: string) =>
    act(
      section === 'notes' ? (id === 'new' ? store.addNote(text) : store.updateNote(id, text))
        : section === 'tasks' ? (id === 'new' ? store.addTask(text) : store.updateTask(id, { title: text }))
          : store.savePreference(text, id === 'new' ? undefined : id)
    );
  const remove = (id: number | string) =>
    act(
      section === 'reminders' ? reminders.cancel(String(id))
        : section === 'notes' ? store.deleteNote(Number(id))
          : section === 'tasks' ? store.deleteTask(Number(id))
            : section === 'preferences' ? store.deletePreference(Number(id))
              : store.deleteToolRun(Number(id))
    );

  const meta = EDITABLE[section];
  const items = data?.section === section ? data.items : null;
  return (
    <Screen title="Hafıza">
      <Choice label="Hafıza bölümü" options={SECTIONS} value={section} onChange={(v) => { setSection(v); setEditing(null); }} />
      {(failure ?? error) && <T accessibilityLiveRegion="assertive">{failure ?? error}</T>}
      {meta && (editing === 'new'
        ? <Editor label={meta.add} onCancel={() => setEditing(null)} onSave={(t) => save('new', t)} />
        : <Row><Button label={meta.add} kind="primary" onPress={() => setEditing('new')} /></Row>)}
      {items?.length === 0 && <Empty>{meta?.empty ?? (section === 'reminders' ? 'Bekleyen hatırlatıcı yok.' : 'Henüz işlem kaydı yok.')}</Empty>}
      {items?.map((item) =>
        meta && editing === item.id ? (
          <Editor key={item.id} label={`${meta.one} düzenle`} initial={item.text} onCancel={() => setEditing(null)} onSave={(t) => save(item.id as number, t)} />
        ) : (
          <Panel key={item.id}>
            <T style={item.done ? { textDecorationLine: 'line-through' } : undefined}>{item.text}</T>
            <T kind="dim">{item.detail}</T>
            <Row>
              {section === 'tasks' && <Button label={item.done ? 'Yeniden aç' : 'Tamamla'} onPress={() => act(store.updateTask(item.id as number, { done: !item.done }))} />}
              {meta && <Button label="Düzenle" onPress={() => setEditing(item.id as number)} />}
              <Button label={section === 'reminders' ? 'İptal et' : 'Sil'} kind="danger" onPress={() => confirmDelete('Bu kayıt', () => remove(item.id))} />
            </Row>
          </Panel>
        )
      )}
    </Screen>
  );
}
