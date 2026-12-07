import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ProfileDetails } from '@/api/types';
import { Banner, Button, Icon, StatusChip, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { colors, fonts, radius } from '@/theme';
import { BottomSheet } from '../shared/BottomSheet';
import type { FieldSpec } from './fields';

/** One dashboard row: what it shows and which fields its pencil opens. */
export interface DetailRow {
  id: string;
  label: MessageKey;
  /** The saved value as words (the server's, never the unsaved draft). */
  value: string;
  keys: string[];
  /** Its title in the sheet. */
  sheetTitle: MessageKey;
  /** The detail waits for the Laboura team (details.pending). */
  pending?: boolean;
  /** The detail is locked by the server: no pencil. */
  locked?: boolean;
}
export interface DetailGroup {
  id: string;
  title: MessageKey;
  /** "From Aadhaar" beside the title. */
  note?: MessageKey;
  rows: DetailRow[];
  foot?: MessageKey;
}

interface Props {
  data: ProfileDetails;
  groups: DetailGroup[];
  salary: { locked: boolean; lowest: string; highest: string; start: string; rows: DetailRow[] };
  fields: FieldSpec[];
  editing: DetailRow | null;
  onEdit: (row: DetailRow | null) => void;
  /** The control for one field (the screen's own editor or its locked words). */
  renderField: (f: FieldSpec) => ReactNode;
  idChecked: boolean;
  onSave: () => void;
  saving: boolean;
  message: { tone: 'ok' | 'error' | 'info'; text: string } | null;
  onAskSalary: () => void;
  askState: 'idle' | 'sending' | 'sent';
  askError: string | null;
}

/**
 * My details for a job seeker (7 Dec 2026 redesign, prototype MyDetails + EditSheet): a dashboard of
 * what Laboura has, one pencil per row opening a sheet for that detail only. Salary and start date
 * show as fixed once the server locks them ("Need a change? Ask us"). A name, date of birth or
 * gender that waits for the team shows "Checking new …" while the old value stays.
 */
export function JobSeekerDetails(p: Props) {
  const { t } = useI18n();
  const editingFields = p.editing ? p.fields.filter((f) => p.editing!.keys.includes(f.key)) : [];
  const idKey = p.editing?.keys.find((k) => k === 'name' || k === 'dateOfBirth' || k === 'gender');
  const idNote = p.idChecked && idKey ? (idKey === 'name' ? 'edit.nameNote' : 'edit.idNote') : null;
  return (
    <View style={styles.gap} testID="details-dashboard">
      {p.groups.map((g) => (
        <View key={g.id}>
          <View style={styles.lblRow}>
            <Text style={styles.lbl}>{t(g.title)}</Text>
            {g.note && p.idChecked ? <Text style={styles.lbl}>{t(g.note)}</Text> : null}
          </View>
          <View style={styles.group}>
            {g.rows.map((r, i) => (
              <View key={r.id} style={[styles.row, i < g.rows.length - 1 && styles.line]} testID={`details-row-${r.id}`}>
                <View style={styles.flex}>
                  <Text variant="muted">{t(r.label)}</Text>
                  <Text variant="bodyStrong" testID={`details-row-${r.id}-value`}>{r.value}</Text>
                  {r.pending ? (
                    <View style={styles.chip}>
                      <StatusChip label={r.id === 'name' ? t('edit.checkingName') : t('edit.checking')} tone="amber" dot testID={`details-row-${r.id}-pending`} />
                    </View>
                  ) : null}
                </View>
                {r.locked ? (
                  <Icon name="lock" size={18} color={colors.faint} />
                ) : (
                  <Pressable accessibilityRole="button" accessibilityLabel={t('edit.pencil', { field: t(r.label) })} onPress={() => p.onEdit(r)} style={styles.pen} testID={`details-edit-${r.id}`}>
                    <Icon name="pencil" size={20} color={colors.blue} />
                  </Pressable>
                )}
              </View>
            ))}
          </View>
          {g.foot ? <Text variant="small" style={styles.foot}>{t(g.foot)}</Text> : null}
        </View>
      ))}

      <View>
        <View style={styles.lblRow}>
          <Text style={styles.lbl}>{t('edit.salaryTitle')}</Text>
          {p.salary.locked ? <Text style={styles.lbl}>{t('edit.fixed')}</Text> : null}
        </View>
        {p.salary.locked ? (
          <View style={[styles.group, styles.pad]} testID="details-salary-locked">
            <View style={styles.three}>
              <View style={styles.flex}>
                <Text variant="muted">{t('edit.lowest')}</Text>
                <Text variant="bodyStrong">{p.salary.lowest}</Text>
              </View>
              <View style={styles.flex}>
                <Text variant="muted">{t('edit.hoping')}</Text>
                <Text variant="bodyStrong">{p.salary.highest}</Text>
              </View>
              <View style={styles.flex}>
                <Text variant="muted">{t('edit.startFrom')}</Text>
                <Text variant="bodyStrong">{p.salary.start}</Text>
              </View>
            </View>
            {p.askState === 'sent' ? (
              <Banner tone="ok" message={t('details.askSent')} testID="details-salary-ask-sent" />
            ) : (
              <>
                <Pressable accessibilityRole="button" onPress={p.onAskSalary} style={styles.askLink} testID="details-salary-ask">
                  <Text style={styles.link}>{p.askState === 'sending' ? t('common.loading') : t('edit.askUs')}</Text>
                </Pressable>
                {p.askError ? <Banner tone="error" message={p.askError} /> : null}
              </>
            )}
          </View>
        ) : (
          <View style={styles.group}>
            {p.salary.rows.map((r, i) => (
              <View key={r.id} style={[styles.row, i < p.salary.rows.length - 1 && styles.line]} testID={`details-row-${r.id}`}>
                <View style={styles.flex}>
                  <Text variant="muted">{t(r.label)}</Text>
                  <Text variant="bodyStrong">{r.value}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={t('edit.pencil', { field: t(r.label) })} onPress={() => p.onEdit(r)} style={styles.pen} testID={`details-edit-${r.id}`}>
                  <Icon name="pencil" size={20} color={colors.blue} />
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </View>
      <Text variant="small" style={styles.foot}>{t('edit.newOffers')}</Text>

      <BottomSheet visible={Boolean(p.editing)} onClose={() => p.onEdit(null)} title={p.editing ? t(p.editing.sheetTitle) : undefined} testID="details-sheet">
        <View style={styles.gap}>
          {editingFields.map((f) => (
            <View key={f.key}>{p.renderField(f)}</View>
          ))}
          {idNote ? <Banner tone="info" message={t(idNote)} testID="details-sheet-note" /> : null}
          {p.message ? <Banner tone={p.message.tone === 'ok' ? 'ok' : p.message.tone === 'error' ? 'error' : 'info'} message={p.message.text} testID="details-message" /> : null}
          <View style={styles.buttons}>
            <Button label={t('common.cancel')} variant="secondary" onPress={() => p.onEdit(null)} style={styles.flex} testID="details-sheet-cancel" />
            <Button label={t('details.saveOne')} onPress={p.onSave} loading={p.saving} style={styles.flex} testID="details-save" />
          </View>
          {!idNote ? <Text variant="small" style={styles.foot}>{t('edit.saveAtOnce')}</Text> : null}
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 14 },
  lblRow: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 6, marginBottom: 8 },
  lbl: { fontFamily: fonts.body700, fontSize: 13, color: colors.faint },
  group: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: 'hidden' },
  pad: { padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 8, paddingVertical: 10, minHeight: 64 },
  line: { borderBottomWidth: 1, borderBottomColor: colors.border },
  pen: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', marginTop: 4 },
  foot: { marginHorizontal: 6, marginTop: 8, color: colors.faint },
  three: { flexDirection: 'row', gap: 8 },
  askLink: { minHeight: 44, justifyContent: 'center' },
  link: { color: colors.blue, fontFamily: fonts.body700 },
  buttons: { flexDirection: 'row', gap: 10 },
});
