import { useState } from 'react';
import { Button } from '../../../components/Button';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { isApiError } from '../../../lib/api/errors';
import { cleanMobileInput, formatMobile, isValidMobile } from '../../../lib/format/phone';
import { useConsoleDrafts } from '../_registration/serverDraft';
import { CallBackDialog } from './CallBackDialog';
import { useSaveCallbackLead } from './api';

/**
 * "Call back later" beside Save on the job seeker form (owner, 19 Dec 2026): the person gave part of their details and
 * said no or hung up. Only the mobile number is needed. Saves the form as a lead with a time to call back (never as a
 * registration), then `onSaved` clears the form. On a form resumed from a lead it saves over that same lead.
 * Shown only in the call agent console.
 */
export function CallBackLaterButton({
  form,
  mobile,
  name,
  leadId,
  onSaved,
}: {
  form: object;
  mobile: string;
  name: string;
  leadId: string | null;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const inConsole = useConsoleDrafts();
  const [open, setOpen] = useState(false);
  const save = useSaveCallbackLead(leadId);
  if (!inConsole) return null;
  const digits = cleanMobileInput(mobile);

  const openDialog = () => {
    if (!isValidMobile(digits)) {
      toast.error(t('cb.needMobile'));
      return;
    }
    save.reset();
    setOpen(true);
  };

  return (
    <>
      <Button onClick={openDialog}>{t('cb.button')}</Button>
      {leadId && <span className="sub">{t('cb.resumeHint')}</span>}
      {open && (
        <CallBackDialog
          open
          title={t('cb.dialog.title')}
          who={t('cb.dialog.who', { name: name.trim() || t('cb.dialog.noName'), number: formatMobile(digits) })}
          intro={t('cb.dialog.intro')}
          saving={save.isPending}
          error={save.error ? (isApiError(save.error) ? save.error.message : t('error.server')) : null}
          onClose={() => setOpen(false)}
          onSave={({ callBackAt, note }) =>
            save.mutate(
              { data: { ...form, mobile: digits }, name: name.trim() || null, mobile: digits, note, callBackAt },
              {
                onSuccess: () => {
                  setOpen(false);
                  toast.success(t('cb.saved'));
                  onSaved();
                },
              },
            )
          }
        />
      )}
    </>
  );
}
