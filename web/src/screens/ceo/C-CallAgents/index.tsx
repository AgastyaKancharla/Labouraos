import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { Modal } from '../../../components/Modal';
import { StatusPill } from '../../../components/Badge';
import { MobileField, TextField } from '../../../components/fields';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { ActionButton } from '../_kit/actions';
import { humanize } from '../_kit/kit';

/**
 * Calling agents (10 Dec 2026): which TeleCMI user rings for which calling phone. The CEO adds a new agent, replaces the
 * TeleCMI user (or the phone) of one, or removes one, here: no secret to edit and no restart. Rows that still come from the
 * server's TELECMI_AGENTS setting show as read only; a row added here wins over the same phone there.
 */
export interface CallAgentRow {
  id: string;
  callingPhone: string;
  agentId: string;
  source: 'screen' | 'server';
  staff: { id: string; name: string; role: string } | null;
  updatedAt: string | null;
}
interface Response {
  rows: CallAgentRow[];
  serverSettingRows: number;
}

export default function CallAgents() {
  const query = useQuery({ queryKey: ['ceo', 'telecmi-agents'], queryFn: () => api.get<Response>('/ceo/telecmi-agents') });
  const [editing, setEditing] = useState<CallAgentRow | 'new' | null>(null);
  const columns: Column<CallAgentRow>[] = [
    { key: 'phone', header: 'Calling phone', cell: (r) => <strong>+91 {r.callingPhone}</strong>, sortValue: (r) => r.callingPhone, filter: 'text', filterValue: (r) => r.callingPhone, csv: (r) => r.callingPhone },
    { key: 'agent', header: 'TeleCMI user', cell: (r) => <code>{r.agentId}</code>, sortValue: (r) => r.agentId, csv: (r) => r.agentId },
    {
      key: 'staff',
      header: 'Set for',
      cell: (r) => (r.staff ? `${r.staff.name} · ${humanize(r.staff.role)}` : <span className="ceo-cell-sub">Nobody has this calling phone yet</span>),
      sortValue: (r) => r.staff?.name ?? '',
      csv: (r) => r.staff?.name ?? '',
    },
    {
      key: 'source',
      header: 'Kept in',
      cell: (r) => (r.source === 'screen' ? <StatusPill tone="good">This screen</StatusPill> : <StatusPill tone="muted">Server setting</StatusPill>),
      filter: 'select',
      filterValue: (r) => (r.source === 'screen' ? 'This screen' : 'Server setting'),
      csv: (r) => r.source,
    },
    {
      key: 'act',
      header: '',
      cell: (r) =>
        r.source === 'screen' ? (
          <div className="ceo-actions" onClick={(e) => e.stopPropagation()}>
            <Button onClick={() => setEditing(r)}>Change</Button>
            <ActionButton
              label="Remove"
              variant="danger"
              title={`Remove the agent for +91 ${r.callingPhone}`}
              description="Calls from this phone stop working until an agent is added again (or the server setting has one for it)."
              run={() => api.delete(`/ceo/telecmi-agents/${r.id}`)}
              success="Agent removed"
            />
          </div>
        ) : (
          <Button onClick={() => setEditing({ ...r, id: '' })}>Take over here</Button>
        ),
    },
  ];
  const rows = query.data?.rows;
  return (
    <div className="lb-page">
      <TopBar
        icon="callCenter"
        iconTone="orange"
        title="Calling agents"
        subtitle="Which TeleCMI user rings for which calling phone. A new agent works within a minute of saving."
        actions={<Button variant="primary" onClick={() => setEditing('new')}>+ Add agent</Button>}
      />
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          caption="Calling agents"
          loading={query.isPending}
          error={query.error}
          onRetry={() => void query.refetch()}
          emptyTitle="No calling agents yet."
          download="calling-agents"
        />
        <div className="ceo-note">
          Find the TeleCMI user id in the TeleCMI dashboard (looks like 5003_33339475). Set the person's calling phone on Team &amp; Access first, then add the pair here.
          {query.data && query.data.serverSettingRows > 0 ? ` ${query.data.serverSettingRows} still come from the server setting; "Take over here" moves one onto this screen.` : ''}
        </div>
      </div>
      {editing && <AgentForm row={editing === 'new' ? null : editing} isNew={editing === 'new' || editing.id === ''} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AgentForm({ row, isNew, onClose }: { row: CallAgentRow | null; isNew: boolean; onClose: () => void }) {
  const [phone, setPhone] = useState(row?.callingPhone ?? '');
  const [agentId, setAgentId] = useState(row?.agentId ?? '');
  const toast = useToast();
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => {
      const body = { callingPhone: phone, agentId: agentId.trim() };
      return isNew ? api.post('/ceo/telecmi-agents', body) : api.put(`/ceo/telecmi-agents/${row!.id}`, body);
    },
    onSuccess: () => {
      toast.success(isNew ? 'Agent added' : 'Agent saved');
      void qc.invalidateQueries({ queryKey: ['ceo', 'telecmi-agents'] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save. Try again.'),
  });
  const bad = !/^[6-9]\d{9}$/.test(phone) || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,59}$/.test(agentId.trim());
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add a calling agent' : 'Change a calling agent'}
      dismissible={!save.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={bad}>Save</Button>
        </>
      }
    >
      <MobileField label="Calling phone" value={phone} onChange={setPhone} required hint="The number set for the person on Team & Access." />
      <TextField label="TeleCMI user id" value={agentId} onChange={setAgentId} required maxLength={60} placeholder="5003_33339475" hint="From the TeleCMI dashboard. One user for one phone." />
    </Modal>
  );
}
