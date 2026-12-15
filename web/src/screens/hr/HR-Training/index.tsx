import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { Tabs } from '../../../components/Tabs';
import { PersonPicker } from '../_kit/PersonPicker';
import { Week1Board } from './Week1Board';
import { COURSE_KIND_NAME, TRAINING_ROLE_NAME, TRAINING_STATUS_NAME, type HrCourseRow, type HrTrainingRecordRow, type HrTrainingSummary } from '../_kit/training';

/**
 * HR-Training: courses people must take, who has done them, who is overdue and whose certificate runs out.
 * HR assigns a course (to everyone in its roles, or named people) and records the result.
 */
export default function HrTraining() {
  const [tab, setTab] = useState<'courses' | 'week1'>('courses');
  return (
    <div className="lb-page">
      <Tabs
        label="Training"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'courses', label: 'Courses and records' },
          { key: 'week1', label: 'Week 1' },
        ]}
      >
        {tab === 'courses' ? <TrainingBoard /> : <Week1Board />}
      </Tabs>
    </div>
  );
}

function TrainingBoard() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [course, setCourse] = useState({ key: '', title: '', kind: 'orientation', role: '', validForMonths: '', passMarkPercent: '' });
  const [assignCourse, setAssignCourse] = useState('');
  const [personCourse, setPersonCourse] = useState('');
  const [personId, setPersonId] = useState('');
  const summary = useQuery({ queryKey: ['hr', 'training', 'summary'], queryFn: () => api.get<HrTrainingSummary>('/hr/training/summary') });
  const courses = useQuery({ queryKey: ['hr', 'training', 'courses'], queryFn: () => api.get<{ rows: HrCourseRow[] }>('/hr/training/courses') });
  const records = useQuery({ queryKey: ['hr', 'training', 'records', status], queryFn: () => api.get<{ rows: HrTrainingRecordRow[] }>('/hr/training/records', { query: { status: status || undefined } }) });
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr', 'training'] });
  const create = useMutation({
    mutationFn: () =>
      api.post('/hr/training/courses', {
        key: course.key.trim(),
        title: course.title.trim(),
        kind: course.kind,
        roles: course.role ? [course.role] : [],
        validForMonths: course.validForMonths ? Number(course.validForMonths) : undefined,
        passMarkPercent: course.passMarkPercent ? Number(course.passMarkPercent) : undefined,
      }),
    onSuccess: () => {
      toast.success('Course added');
      setCourse({ ...course, key: '', title: '' });
      refresh();
    },
    onError,
  });
  const assign = useMutation({
    mutationFn: () => api.post<{ assigned: number; skipped: number }>('/hr/training/assign', { courseId: assignCourse, everyone: true }),
    onSuccess: (res) => {
      toast.success(`Assigned to ${res.assigned} people${res.skipped ? ` (${res.skipped} already had it)` : ''}`);
      refresh();
    },
    onError,
  });
  /** BUG-HR-02: a course with no role (or any course, for one named person) can be assigned without "everyone in its role". */
  const assignOne = useMutation({
    mutationFn: () => api.post<{ assigned: number; skipped: number }>('/hr/training/assign', { courseId: personCourse, staffIds: [personId] }),
    onSuccess: (res) => {
      toast.success(res.assigned ? 'Assigned' : 'Already assigned to this person');
      setPersonId('');
      refresh();
    },
    onError,
  });
  const complete = useMutation({
    mutationFn: ({ id, score }: { id: string; score?: number }) => api.put(`/hr/training/records/${id}/complete`, { scorePercent: score }),
    onSuccess: refresh,
    onError,
  });
  const record = (r: HrTrainingRecordRow) => {
    const needsScore = (courses.data?.rows.find((c) => c.id === r.courseId)?.passMarkPercent ?? null) !== null;
    if (!needsScore) return complete.mutate({ id: r.id });
    const score = Number((window.prompt('Score in percent (0 to 100)') ?? '').replace(/[^0-9]/g, ''));
    if (Number.isNaN(score)) return;
    complete.mutate({ id: r.id, score });
  };
  const tone = (s: string) => (s === 'completed' ? 'good' : s === 'overdue' || s === 'failed' || s === 'expired' ? 'danger' : 'warn');
  const courseColumns: Column<HrCourseRow>[] = [
    { key: 'title', header: 'Course', sortValue: (c) => c.title, cell: (c) => c.title, csv: (c) => c.title },
    { key: 'key', header: 'Key', cell: (c) => c.key, hideOnPhone: true },
    { key: 'kind', header: 'Kind', cell: (c) => COURSE_KIND_NAME[c.kind] ?? c.kind },
    { key: 'roles', header: 'For role', cell: (c) => (c.roles.length ? c.roles.map((r) => TRAINING_ROLE_NAME[r] ?? r).join(', ') : 'Anyone (assign by name)') },
    { key: 'pass', header: 'Pass mark', cell: (c) => (c.passMarkPercent === null ? '—' : `${c.passMarkPercent}%`), hideOnPhone: true },
    { key: 'valid', header: 'Valid for', cell: (c) => (c.validForMonths === null ? '—' : `${c.validForMonths} months`), hideOnPhone: true },
    { key: 'status', header: 'State', cell: (c) => <StatusPill tone={c.active ? 'good' : 'muted'}>{c.active ? 'Active' : 'Retired'}</StatusPill> },
  ];
  const columns: Column<HrTrainingRecordRow>[] = [
    { key: 'person', header: 'Person', sortValue: (r) => r.staffName ?? '', cell: (r) => `${r.staffName ?? '—'} (${r.staffCode ?? ''})`, csv: (r) => r.staffName ?? '' },
    { key: 'course', header: 'Course', cell: (r) => r.course ?? '—' },
    { key: 'due', header: 'Due', cell: (r) => r.dueOn ?? '—' },
    { key: 'score', header: 'Score', cell: (r) => (r.scorePercent === null ? '—' : `${r.scorePercent}%`), hideOnPhone: true },
    { key: 'valid', header: 'Valid until', cell: (r) => r.validUntil ?? '—', hideOnPhone: true },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={tone(r.status)}>{TRAINING_STATUS_NAME[r.status]}</StatusPill> },
    {
      key: 'act',
      header: 'Record result',
      cell: (r) =>
        r.status === 'assigned' || r.status === 'overdue' ? (
          <Button size="compact" aria-label={`Record result for ${r.staffName} ${r.course}`} disabled={complete.isPending} onClick={() => record(r)}>
            Record
          </Button>
        ) : null,
    },
  ];
  const s = summary.data;
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Training" subtitle="Courses people must take, who is behind, and whose certificate runs out." showSearch={false} />
      {s ? (
        <Card title="Where things stand">
          <p>
            {s.overdue} overdue · {s.assigned} to do · {s.failed} failed · {s.expired} expired · {s.expiringSoon} expiring in 30 days · {s.completed} done
          </p>
        </Card>
      ) : null}
      <Card title="Add a course">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <TextField label="Short key (letters and dashes)" value={course.key} onChange={(v) => setCourse({ ...course, key: v })} />
          <TextField label="Course name" value={course.title} onChange={(v) => setCourse({ ...course, title: v })} />
          <SelectField label="Kind" value={course.kind} onChange={(v) => setCourse({ ...course, kind: v })} options={Object.entries(COURSE_KIND_NAME).map(([value, label]) => ({ value, label }))} />
          <SelectField label="For role" value={course.role} onChange={(v) => setCourse({ ...course, role: v })} placeholder="Pick people by name later" options={Object.entries(TRAINING_ROLE_NAME).map(([value, label]) => ({ value, label }))} />
          <TextField label="Pass mark in percent (optional)" value={course.passMarkPercent} onChange={(v) => setCourse({ ...course, passMarkPercent: v })} inputMode="numeric" />
          <TextField label="Certificate valid for months (optional)" value={course.validForMonths} onChange={(v) => setCourse({ ...course, validForMonths: v })} inputMode="numeric" />
          <Button type="submit" disabled={create.isPending}>
            Add course
          </Button>
        </form>
      </Card>
      <Card title="All courses">
        <DataTable
          caption="Courses"
          columns={courseColumns}
          rows={courses.data?.rows}
          rowKey={(c) => c.id}
          loading={courses.isPending}
          error={courses.isError ? courses.error : undefined}
          onRetry={() => void courses.refetch()}
          emptyTitle="No courses yet"
          emptyBody="Add one above."
          pageSize={25}
        />
      </Card>
      <Card title="Assign a course to everyone in its role">
        <SelectField label="Course" value={assignCourse} onChange={setAssignCourse} placeholder="Pick a course" options={(courses.data?.rows ?? []).filter((c) => c.roles.length > 0).map((c) => ({ value: c.id, label: c.title }))} />
        <Button disabled={!assignCourse || assign.isPending} onClick={() => assign.mutate()}>
          Assign to everyone
        </Button>
      </Card>
      <Card title="Assign a course to one person">
        <SelectField label="Course" value={personCourse} onChange={setPersonCourse} placeholder="Pick a course" options={(courses.data?.rows ?? []).map((c) => ({ value: c.id, label: c.title }))} />
        <PersonPicker value={personId} onChange={setPersonId} label="Person" />
        <Button disabled={!personCourse || !personId || assignOne.isPending} onClick={() => assignOne.mutate()}>
          Assign to this person
        </Button>
      </Card>
      <Card>
        <SelectField label="Show" value={status} onChange={setStatus} placeholder="All" options={Object.entries(TRAINING_STATUS_NAME).map(([value, label]) => ({ value, label }))} />
      </Card>
      <DataTable caption="Training records" columns={columns} rows={records.data?.rows} rowKey={(r) => r.id} loading={records.isPending} error={records.isError ? records.error : undefined} onRetry={() => void records.refetch()} emptyTitle="No training yet" emptyBody="Add a course and assign it." pageSize={25} />
    </div>
  );
}
