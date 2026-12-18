import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { quickReplyKeys, type QuickReply } from '../../call-agent/CA18-WhatsApp/QuickReplies';
import '../../call-agent/CA18-WhatsApp/quick-replies.css';

const TEXT_MAX = 1000;
const TITLE_MAX = 60;
const errorText = (e: unknown) => (isApiError(e) ? e.message : 'Something went wrong. Try again.');

interface Draft {
  shortcut: string;
  title: string;
  text: string;
}

/** The form for a new quick reply and for changing one. The server checks everything again. */
function QuickReplyForm({ initial, saveLabel, saving, onSave, onCancel }: { initial: Draft; saveLabel: string; saving: boolean; onSave: (d: Draft) => void; onCancel?: () => void }) {
  const [draft, setDraft] = useState<Draft>(initial);
  const shortcut = draft.shortcut.trim().replace(/^\//, '').toLowerCase();
  const shortcutOk = /^[a-z0-9][a-z0-9-]{0,29}$/.test(shortcut);
  const length = [...draft.text.trim()].length;
  const ok = shortcutOk && draft.title.trim().length > 0 && draft.title.trim().length <= TITLE_MAX && length > 0 && length <= TEXT_MAX;
  return (
    <form
      className="qr-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave({ shortcut, title: draft.title.trim(), text: draft.text.trim() });
      }}
    >
      <TextField
        label="Shortcut"
        value={draft.shortcut}
        onChange={(v) => setDraft({ ...draft, shortcut: v })}
        hint="Agents type / and this word in the reply box. Small letters, numbers and dashes, for example video."
        error={draft.shortcut.trim() && !shortcutOk ? 'Use small letters, numbers and dashes only (up to 30).' : undefined}
        maxLength={31}
      />
      <TextField label="Button name" value={draft.title} onChange={(v) => setDraft({ ...draft, title: v })} hint="What the button above the reply box says." maxLength={TITLE_MAX} />
      <label>
        Words
        <textarea aria-label="Words" value={draft.text} maxLength={TEXT_MAX} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
      </label>
      <p className="sub">
        {length} / {TEXT_MAX}. Any language. Kannada first and a short English line works best. The agent sees the words in the reply box, checks them and sends them.
      </p>
      <div className="qr-actions">
        <Button type="submit" variant="primary" disabled={!ok} loading={saving}>{saveLabel}</Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

/**
 * C-QuickReplies (owner, 18 Dec 2026): the CEO and the Manager add, change, reorder and switch off the WhatsApp
 * quick replies agents put into the reply box with one tap. Switched-off ones stay here and can be switched on
 * again. Every change is kept in the audit log with the words before and after. The server allows only these two
 * roles; everyone else is refused there, whatever this screen shows.
 */
export default function QuickRepliesScreen() {
  const toast = useToast();
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const list = useQuery({ queryKey: quickReplyKeys.all(), queryFn: () => api.get<{ rows: QuickReply[] }>('/whatsapp/quick-replies/all') });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: quickReplyKeys.all() });
    void client.invalidateQueries({ queryKey: quickReplyKeys.active() });
  };
  const create = useMutation({
    mutationFn: (d: Draft) => api.post<QuickReply>('/whatsapp/quick-replies', d),
    onSuccess: () => { toast.success('Quick reply added'); setAdding(false); refresh(); },
    onError: (e) => toast.error(errorText(e)),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Draft> & { active?: boolean } }) => api.patch<QuickReply>(`/whatsapp/quick-replies/${encodeURIComponent(id)}`, body),
    onSuccess: (_, v) => { toast.success(v.body.active === false ? 'Switched off' : v.body.active === true ? 'Switched on' : 'Saved'); setEditing(null); refresh(); },
    onError: (e) => toast.error(errorText(e)),
  });
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.post<{ rows: QuickReply[] }>('/whatsapp/quick-replies/order', { ids }),
    onSuccess: (data) => { client.setQueryData(quickReplyKeys.all(), data); refresh(); },
    onError: (e) => { toast.error(errorText(e)); refresh(); },
  });
  const rows = list.data?.rows ?? [];
  const move = (index: number, by: -1 | 1) => {
    const ids = rows.map((r) => r.id);
    const to = index + by;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to]!, ids[index]!];
    reorder.mutate(ids);
  };

  return (
    <div className="lb-page">
      <TopBar
        eyebrow="WhatsApp"
        title="Quick replies"
        subtitle="Saved answers agents put into the WhatsApp reply box with one tap, or by typing / and the shortcut. They check the words and send them; nothing sends by itself."
        showSearch={false}
        actions={!adding ? <Button variant="primary" onClick={() => setAdding(true)}>Add a quick reply</Button> : undefined}
      />
      {adding && (
        <Card title="New quick reply" aria-label="New quick reply">
          <QuickReplyForm initial={{ shortcut: '', title: '', text: '' }} saveLabel="Add" saving={create.isPending} onSave={(d) => create.mutate(d)} onCancel={() => setAdding(false)} />
        </Card>
      )}
      {list.error && !list.data && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {!list.data && !list.error && <SkeletonCard height={240} />}
      {list.data && rows.length === 0 && <EmptyState emoji="💬" title="No quick replies yet. Add the first one." />}
      {rows.length > 0 && (
        <Card title={`${rows.filter((r) => r.active).length} switched on · ${rows.filter((r) => !r.active).length} switched off`}>
          <p className="sub">Agents see them in this order. Switched-off ones stay here but are not shown to agents.</p>
          <ol className="qr-list">
            {rows.map((r, i) => (
              <li key={r.id} className={`qr-item${r.active ? '' : ' off'}`} aria-label={r.title}>
                {editing === r.id ? (
                  <QuickReplyForm
                    initial={{ shortcut: r.shortcut, title: r.title, text: r.text }}
                    saveLabel="Save"
                    saving={update.isPending}
                    onSave={(d) => update.mutate({ id: r.id, body: d })}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <>
                    <div className="qr-item-head">
                      <span className="nm">{r.title}</span>
                      <span className="tag tn">/{r.shortcut}</span>
                      <span className={`tag ${r.active ? 'tg' : 'ta'}`}>{r.active ? 'On' : 'Off'}</span>
                    </div>
                    <p className="qr-text">{r.text}</p>
                    <div className="qr-actions">
                      <Button onClick={() => setEditing(r.id)}>Change</Button>
                      <Button loading={update.isPending && update.variables?.id === r.id && update.variables.body.active !== undefined} onClick={() => update.mutate({ id: r.id, body: { active: !r.active } })}>
                        {r.active ? 'Switch off' : 'Switch on'}
                      </Button>
                      <Button aria-label={`Move ${r.title} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}>↑ Up</Button>
                      <Button aria-label={`Move ${r.title} down`} disabled={i === rows.length - 1 || reorder.isPending} onClick={() => move(i, 1)}>↓ Down</Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
