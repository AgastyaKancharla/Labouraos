import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import WhatsAppTab from './index';
import { VoiceRecorder } from './VoiceRecorder';
import { clockText, pickedKind, recorderType, sizeText } from './mediaSend';

// Agents send photos, voice notes and files from the composer (owner, 18 Dec 2026).
// NOW is Wed 11 Nov 2026, 11:30 IST; the chat's 24-hour window is open unless a test closes it.

const row = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Ravi Kumar', displayName: 'Ravi Kumar', initials: 'RK', subjectType: 'job_seeker', subjectId: 'js1', subjectCode: 'JS-00012',
  isNew: false, phone: '98765 43210', status: 'open', outcome: null, unreadCount: 0, lastMessageAt: '2026-11-11T05:35:00Z',
  lastMessage: { text: 'Any update on my job?', direction: 'in', at: '2026-11-11T05:35:00Z', status: 'received', kind: 'text', mediaType: null },
  ad: null, lastInboundAt: '2026-11-11T05:35:00Z', waitingSince: null, waitingWorkMinutes: 0, windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, autoReplied: false,
  ...over,
});

const msg = (over: Record<string, unknown> = {}) => ({
  id: 'm1', direction: 'in', kind: 'text', text: 'Any update on my job?', templateName: null, status: 'received', at: '2026-11-11T05:35:00Z', by: null,
  replyTo: null, reaction: null, location: null, forwarded: false, errorText: null,
  ...over,
});

const thread = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Ravi Kumar', displayName: 'Ravi Kumar', initials: 'RK', profileName: 'Ravi', phone: '98765 43210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' }, status: 'open', outcome: null, outcomeNote: null,
  unreadCount: 0, ad: null, lastReadAt: null, hasMore: false, waitingSince: null, waitingWorkMinutes: 0, windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z', assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, canAct: true, canTake: false,
  links: { registration: true, agreement: false, referral_terms: false },
  templates: [{ name: 'whatsapp_follow_up', label: 'Continue the conversation (after 24 hours)', text: 'Hi Ravi, this is Laboura replying…' }],
  outcomes: ['registered', 'call_booked'],
  messages: [msg()],
  ...over,
});

const render = () => renderScreen(<WhatsAppTab />, { portal: 'call-agent', path: '/call-agent/whatsapp?c=w1', route: '/call-agent/whatsapp', now: NOW });

/** A file of `bytes` bytes (the content does not matter to the screen; the server reads the real type). */
const fileOf = (name: string, type: string, bytes = 2048) => {
  const file = new File([new Uint8Array(Math.min(bytes, 4096))], name, { type });
  if (bytes > 4096) Object.defineProperty(file, 'size', { value: bytes });
  return file;
};

/** What the browser does once the person picks a file in the system dialog (the 📎 button opened it). */
const pick = (file: File) => fireEvent.change(screen.getByTestId('wa-file-input'), { target: { files: [file] } });

type Sent = { name: string | null; type: string | null; caption: string | null };
/** A POST /media handler that keeps what each request carried. */
function mediaRoute(sent: Sent[], answer: unknown = { sent: true, id: 'm9' }) {
  return ({ init }: { init: RequestInit }) => {
    const form = init.body as FormData;
    const file = form.get('file');
    sent.push({ name: file instanceof File ? file.name : null, type: file instanceof Blob ? file.type : null, caption: form.get('caption') as string | null });
    return answer;
  };
}

const chatRoutes = (extra: Record<string, unknown> = {}) => ({
  'GET /whatsapp/conversations': { rows: [row()] },
  'GET /whatsapp/conversations/w1': thread(),
  'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
  'POST /whatsapp/conversations/w1/typing': { ok: true },
  ...extra,
});

beforeEach(() => {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn(() => 'blob:preview') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
});

describe('WhatsApp media: helpers', () => {
  it('tells the kind of a picked file by name or type, and refuses what WhatsApp will not take', () => {
    expect(pickedKind({ name: 'shop.JPG', type: '' })).toBe('image');
    expect(pickedKind({ name: 'blob', type: 'image/png' })).toBe('image');
    expect(pickedKind({ name: 'offer.pdf', type: 'application/pdf' })).toBe('document');
    expect(pickedKind({ name: 'sheet.xlsx', type: '' })).toBe('document');
    expect(pickedKind({ name: 'song.mp3', type: 'audio/mpeg' })).toBe('audio');
    expect(pickedKind({ name: 'voice-note', type: 'audio/webm;codecs=opus' })).toBe('audio');
    expect(pickedKind({ name: 'clip.mp4', type: 'video/mp4' })).toBe('video');
    expect(pickedKind({ name: 'logo.svg', type: 'image/svg+xml' })).toBeNull();
    expect(pickedKind({ name: 'fun.gif', type: 'image/gif' })).toBeNull();
    expect(pickedKind({ name: 'run.exe', type: 'application/octet-stream' })).toBeNull();
  });

  it('writes sizes and times plainly', () => {
    expect(sizeText(830 * 1024)).toBe('830 KB');
    expect(sizeText(100)).toBe('1 KB');
    expect(sizeText(6 * 1024 * 1024)).toBe('6.0 MB');
    expect(clockText(0)).toBe('0:00');
    expect(clockText(65)).toBe('1:05');
    expect(clockText(120)).toBe('2:00');
  });

  it('records Ogg/Opus where the browser can, else WebM/Opus for the server to remux', () => {
    expect(recorderType(undefined)).toBeUndefined();
    expect(recorderType(() => true)).toBe('audio/ogg;codecs=opus');
    expect(recorderType((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(recorderType((t) => t === 'audio/webm')).toBe('audio/webm');
    expect(recorderType(() => false)).toBeUndefined();
    expect(recorderType(() => {
      throw new Error('old browser');
    })).toBeUndefined();
  });
});

describe('WhatsApp media: attach a photo or file', () => {
  it('shows the photo with a caption box; Send posts the file and caption, then the preview closes', async () => {
    const sent: Sent[] = [];
    const api = mockApi(chatRoutes({ 'POST /whatsapp/conversations/w1/media': mediaRoute(sent) }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    const attach = screen.getByRole('button', { name: 'Attach a photo or file' });
    expect(attach).toBeEnabled();
    pick(fileOf('shop front.jpg', 'image/jpeg'));

    const preview = screen.getByRole('region', { name: 'Send this file' });
    expect(within(preview).getByRole('img', { name: 'shop front.jpg' })).toHaveAttribute('src', 'blob:preview');
    expect(within(preview).getByText('shop front.jpg')).toBeInTheDocument();
    expect(within(preview).getByText(/2 KB/)).toBeInTheDocument();
    const caption = within(preview).getByLabelText('Caption (optional)');
    expect(caption).toHaveFocus();
    expect(caption).toHaveAttribute('maxlength', '1000');
    expect(attach).toBeDisabled();
    expect(screen.getByRole('button', { name: /voice note/ })).toBeDisabled();

    await userEvent.type(caption, '  Our new office  ');
    await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ name: 'shop front.jpg', type: 'image/jpeg', caption: 'Our new office' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Send this file' })).not.toBeInTheDocument());
    // The chat and the list are read again so the sent photo shows.
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations/w1').length).toBeGreaterThan(1));
    expect(screen.getByRole('button', { name: 'Attach a photo or file' })).toBeEnabled();
  });

  it('Enter in the caption sends; a PDF goes with no caption when none is typed', async () => {
    const sent: Sent[] = [];
    mockApi(chatRoutes({ 'POST /whatsapp/conversations/w1/media': mediaRoute(sent) }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    pick(fileOf('offer.pdf', 'application/pdf'));
    const preview = screen.getByRole('region', { name: 'Send this file' });
    expect(within(preview).queryByRole('img')).not.toBeInTheDocument();
    expect(within(preview).getByText('offer.pdf')).toBeInTheDocument();
    await userEvent.type(within(preview).getByLabelText('Caption (optional)'), '{Enter}');
    await waitFor(() => expect(sent).toEqual([{ name: 'offer.pdf', type: 'application/pdf', caption: null }]));
  });

  it('audio gets no caption box', async () => {
    const sent: Sent[] = [];
    mockApi(chatRoutes({ 'POST /whatsapp/conversations/w1/media': mediaRoute(sent) }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    pick(fileOf('song.mp3', 'audio/mpeg'));
    const preview = screen.getByRole('region', { name: 'Send this file' });
    expect(within(preview).queryByLabelText('Caption (optional)')).not.toBeInTheDocument();
    expect(within(preview).getByText('WhatsApp shows no caption on audio.')).toBeInTheDocument();
    await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(sent).toEqual([{ name: 'song.mp3', type: 'audio/mpeg', caption: null }]));
  });

  it('a photo over 5 MB, a file over 16 MB, a wrong type or an empty file says so in plain words and cannot be sent', async () => {
    const api = mockApi(chatRoutes({ 'POST /whatsapp/conversations/w1/media': { sent: true, id: 'm9' } }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    const cases: [File, string][] = [
      [fileOf('big.jpg', 'image/jpeg', 6 * 1024 * 1024), 'This photo is 6.0 MB. Photos can be at most 5 MB on WhatsApp.'],
      [fileOf('huge.pdf', 'application/pdf', 17 * 1024 * 1024), 'This file is 17.0 MB. Files can be at most 16 MB on WhatsApp.'],
      [fileOf('logo.svg', 'image/svg+xml'), 'WhatsApp cannot take this file. Send a photo (JPG or PNG), a PDF, Word, Excel or PowerPoint file, audio (MP3, AAC, M4A, AMR) or an MP4 video.'],
      [fileOf('nothing.pdf', 'application/pdf', 0), 'This file is empty.'],
    ];
    for (const [file, text] of cases) {
      // The picker's list is only a hint: a phone's picker may hand over anything.
      pick(file);
      const preview = screen.getByRole('region', { name: 'Send this file' });
      expect(within(preview).getByRole('alert')).toHaveTextContent(text);
      expect(within(preview).queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
      expect(within(preview).queryByLabelText('Caption (optional)')).not.toBeInTheDocument();
      await userEvent.click(within(preview).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('region', { name: 'Send this file' })).not.toBeInTheDocument();
    }
    expect(api.calls('POST /whatsapp/conversations/w1/media')).toHaveLength(0);
    // Cancel puts the cursor back in the reply box.
    expect(screen.getByLabelText('Your reply')).toHaveFocus();
  });

  it("the server's refusal shows in the preview, which stays open; Escape then cancels", async () => {
    mockApi(chatRoutes({
      'POST /whatsapp/conversations/w1/media': apiError(415, 'WhatsApp cannot take this file. Send a photo (JPG or PNG), a PDF, Word, Excel or PowerPoint file, audio or an MP4 video.'),
    }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    pick(fileOf('renamed.jpg', 'image/jpeg'));
    const preview = screen.getByRole('region', { name: 'Send this file' });
    await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
    expect(await within(preview).findByRole('alert')).toHaveTextContent('WhatsApp cannot take this file.');
    expect(screen.getByRole('region', { name: 'Send this file' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Send this file' })).not.toBeInTheDocument();
  });

  it('a closed window shows the template picker and no attach or mic button', async () => {
    mockApi(chatRoutes({
      'GET /whatsapp/conversations': { rows: [row({ windowOpen: false })] },
      'GET /whatsapp/conversations/w1': thread({ windowOpen: false, windowEndsAt: null }),
    }));
    signInAs('call_agent');
    render();
    expect(await screen.findByLabelText('Send a template')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attach a photo or file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /voice note/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('wa-file-input')).not.toBeInTheDocument();
  });

  it('a sent photo shows in the chat like an incoming one, with its ticks; a failed one offers Retry', async () => {
    const api = mockApi(chatRoutes({
      'GET /whatsapp/conversations/w1': thread({
        messages: [
          msg({ id: 'm2', direction: 'out', kind: 'other', text: '📷 Photo · Our new office', media: { type: 'image' }, status: 'delivered', by: 'Deepa', at: '2026-11-11T05:40:00Z' }),
          msg({ id: 'm3', direction: 'out', kind: 'other', text: '📄 offer.pdf', media: { type: 'document', fileName: 'offer.pdf' }, status: 'failed', errorText: 'WhatsApp did not take it', by: 'Deepa', at: '2026-11-11T05:41:00Z' }),
        ],
      }),
      'GET /whatsapp/messages/m2/media': 'photo-bytes',
      'POST /whatsapp/messages/m3/retry': { sent: true, id: 'm4' },
    }));
    signInAs('call_agent');
    render();
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    expect(within(list).getByText(/Our new office/)).toBeInTheDocument();
    expect(within(list).getByRole('img', { name: 'Delivered' })).toBeInTheDocument();
    await userEvent.click(within(list).getAllByRole('button', { name: 'Open' })[0]);
    await waitFor(() => expect(api.calls('GET /whatsapp/messages/m2/media')).toHaveLength(1));
    expect(await within(list).findByRole('img', { name: 'Photo sent on WhatsApp' })).toHaveAttribute('src', 'blob:preview');
    await userEvent.click(within(list).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/messages/m3/retry')).toHaveLength(1));
  });
});

/** A stand-in for the browser's MediaRecorder: stop() hands over one chunk and then fires onstop. */
class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static supported = ['audio/webm;codecs=opus', 'audio/webm'];
  static isTypeSupported(type: string) {
    return FakeRecorder.supported.includes(type);
  }
  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  timeslice: number | undefined;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown, options?: { mimeType?: string }) {
    this.mimeType = options?.mimeType ?? '';
    FakeRecorder.instances.push(this);
  }
  start(timeslice?: number) {
    this.timeslice = timeslice;
    this.state = 'recording';
  }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: this.mimeType }) });
    this.onstop?.();
  }
}

describe('WhatsApp media: voice notes', () => {
  let track: { stop: ReturnType<typeof vi.fn> };
  let getUserMedia: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    FakeRecorder.instances = [];
    FakeRecorder.supported = ['audio/webm;codecs=opus', 'audio/webm'];
    track = { stop: vi.fn() };
    getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  });
  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  });

  it('records, shows the timer, stops, plays back and sends voice-note.webm; the microphone is released', async () => {
    const sent: Sent[] = [];
    mockApi(chatRoutes({ 'POST /whatsapp/conversations/w1/media': mediaRoute(sent) }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    await userEvent.click(screen.getByRole('button', { name: 'Record a voice note' }));

    const bar = screen.getByRole('region', { name: 'Record a voice note' });
    expect(await within(bar).findByRole('timer')).toHaveTextContent('Recording 0:00 of 2:00');
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    const rec = FakeRecorder.instances.at(-1)!;
    expect(rec.mimeType).toBe('audio/webm;codecs=opus');
    expect(rec.state).toBe('recording');
    // The reply box is replaced by the bar while recording.
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    await waitFor(() => expect(within(bar).getByRole('timer')).toHaveTextContent('Recording 0:01 of 2:00'), { timeout: 2500 });
    expect(within(bar).getByRole('button', { name: 'Stop' })).toHaveFocus();

    await userEvent.click(within(bar).getByRole('button', { name: 'Stop' }));
    expect(track.stop).toHaveBeenCalled();
    expect(within(bar).getByLabelText('Voice note, 0:01')).toHaveAttribute('src', 'blob:preview');
    expect(within(bar).queryByRole('timer')).not.toBeInTheDocument();
    const send = within(bar).getByRole('button', { name: 'Send voice note' });
    expect(send).toHaveFocus();
    await userEvent.click(send);
    await waitFor(() => expect(sent).toEqual([{ name: 'voice-note.webm', type: 'audio/webm;codecs=opus', caption: null }]));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Record a voice note' })).not.toBeInTheDocument());
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
  });

  it('Firefox records Ogg/Opus, sent as voice-note.ogg', async () => {
    FakeRecorder.supported = ['audio/ogg;codecs=opus'];
    const sent: Sent[] = [];
    mockApi(chatRoutes({ 'POST /whatsapp/conversations/w1/media': mediaRoute(sent) }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    await userEvent.click(screen.getByRole('button', { name: 'Record a voice note' }));
    const bar = screen.getByRole('region', { name: 'Record a voice note' });
    await userEvent.click(await within(bar).findByRole('button', { name: 'Stop' }));
    await userEvent.click(within(bar).getByRole('button', { name: 'Send voice note' }));
    await waitFor(() => expect(sent).toEqual([{ name: 'voice-note.ogg', type: 'audio/ogg;codecs=opus', caption: null }]));
  });

  it('Delete (or Escape) throws the recording away and sends nothing', async () => {
    const api = mockApi(chatRoutes({ 'POST /whatsapp/conversations/w1/media': { sent: true, id: 'm9' } }));
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    await userEvent.click(screen.getByRole('button', { name: 'Record a voice note' }));
    let bar = screen.getByRole('region', { name: 'Record a voice note' });
    await userEvent.click(await within(bar).findByRole('button', { name: 'Delete' }));
    expect(screen.queryByRole('region', { name: 'Record a voice note' })).not.toBeInTheDocument();
    expect(track.stop).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Record a voice note' }));
    bar = screen.getByRole('region', { name: 'Record a voice note' });
    await userEvent.click(await within(bar).findByRole('button', { name: 'Stop' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Record a voice note' })).not.toBeInTheDocument();
    expect(api.calls('POST /whatsapp/conversations/w1/media')).toHaveLength(0);
  });

  it('a refused microphone says how to allow it', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
    mockApi(chatRoutes());
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    await userEvent.click(screen.getByRole('button', { name: 'Record a voice note' }));
    const bar = screen.getByRole('region', { name: 'Record a voice note' });
    expect(await within(bar).findByRole('alert')).toHaveTextContent('Allow the microphone for this site to record a voice note.');
    await userEvent.click(within(bar).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Your reply')).toBeInTheDocument();
  });

  it('a missing microphone gives a plain message', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('No device', 'NotFoundError'));
    mockApi(chatRoutes());
    signInAs('call_agent');
    renderScreen(<VoiceRecorder conversationId="w1" onClose={() => undefined} />, { now: NOW });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't start the microphone. Check it is connected and try again.");
  });

  it('stops by itself at the limit and says so', async () => {
    mockApi(chatRoutes());
    signInAs('call_agent');
    renderScreen(<VoiceRecorder conversationId="w1" onClose={() => undefined} maxSeconds={1} />, { now: NOW });
    expect(await screen.findByRole('timer')).toHaveTextContent('Recording 0:00 of 0:01');
    expect(await screen.findByRole('button', { name: 'Send voice note' }, { timeout: 2500 })).toBeInTheDocument();
    expect(screen.getByText('Voice notes stop at 2 minutes.')).toBeInTheDocument();
    expect(FakeRecorder.instances.at(-1)!.state).toBe('inactive');
    expect(track.stop).toHaveBeenCalled();
  });

  it("a failed send keeps the recording and shows the server's words", async () => {
    mockApi(chatRoutes({
      'POST /whatsapp/conversations/w1/media': apiError(409, 'The 24-hour window has closed. Send a template instead.'),
    }));
    signInAs('call_agent');
    const onClose = vi.fn();
    renderScreen(<VoiceRecorder conversationId="w1" onClose={onClose} />, { now: NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send voice note' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The 24-hour window has closed.');
    expect(screen.getByRole('button', { name: 'Send voice note' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("React's dev double start (StrictMode) keeps the real recording and frees the first microphone", async () => {
    mockApi(chatRoutes());
    signInAs('call_agent');
    const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
    tracks.forEach((t) => getUserMedia.mockImplementationOnce(async () => ({ getTracks: () => [t] })));
    configure({ reactStrictMode: true });
    try {
      renderScreen(<VoiceRecorder conversationId="w1" onClose={() => undefined} />, { now: NOW });
      expect(await screen.findByRole('timer')).toBeInTheDocument();
      expect(getUserMedia).toHaveBeenCalledTimes(2);
      expect(tracks[0].stop).toHaveBeenCalled();
      expect(tracks[1].stop).not.toHaveBeenCalled();
      expect(FakeRecorder.instances).toHaveLength(1);
      await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
      expect(screen.getByRole('button', { name: 'Send voice note' })).toBeInTheDocument();
      expect(tracks[1].stop).toHaveBeenCalled();
    } finally {
      configure({ reactStrictMode: false });
    }
  });

  it('closing the bar while recording releases the microphone', async () => {
    mockApi(chatRoutes());
    signInAs('call_agent');
    const view = renderScreen(<VoiceRecorder conversationId="w1" onClose={() => undefined} />, { now: NOW });
    await screen.findByRole('timer');
    act(() => view.unmount());
    expect(track.stop).toHaveBeenCalled();
    expect(FakeRecorder.instances.at(-1)!.state).toBe('inactive');
  });

  it('a browser with no recorder shows the mic button switched off, saying why', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    mockApi(chatRoutes());
    signInAs('call_agent');
    render();
    await screen.findByLabelText('Your reply');
    expect(screen.getByRole('button', { name: 'This browser cannot record voice notes' })).toBeDisabled();
  });
});
