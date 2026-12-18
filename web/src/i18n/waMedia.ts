/* WhatsApp inbox (owner, 18 Dec 2026): agents send photos, voice notes and files from the composer
   (screens/call-agent/CA18-WhatsApp: AttachPreview, VoiceRecorder). */

export const waMediaEn = {
  'wa.media.attach': 'Attach a photo or file',
  'wa.media.mic': 'Record a voice note',
  'wa.media.micUnsupported': 'This browser cannot record voice notes',
  'wa.media.previewTitle': 'Send this file',
  'wa.media.captionLabel': 'Caption (optional)',
  'wa.media.captionPlaceholder': 'Add a caption',
  'wa.media.noCaptionOnAudio': 'WhatsApp shows no caption on audio.',
  'wa.media.send': 'Send',
  'wa.media.cancel': 'Cancel',
  'wa.media.wrongType': 'WhatsApp cannot take this file. Send a photo (JPG or PNG), a PDF, Word, Excel or PowerPoint file, audio (MP3, AAC, M4A, AMR) or an MP4 video.',
  'wa.media.photoTooBig': 'This photo is {size}. Photos can be at most 5 MB on WhatsApp.',
  'wa.media.fileTooBig': 'This file is {size}. Files can be at most 16 MB on WhatsApp.',
  'wa.media.empty': 'This file is empty.',
  'wa.media.recording': 'Recording',
  'wa.media.recordingTime': '{time} of {max}',
  'wa.media.stop': 'Stop',
  'wa.media.delete': 'Delete',
  'wa.media.sendVoice': 'Send voice note',
  'wa.media.voiceReady': 'Voice note, {time}',
  'wa.media.voiceLimit': 'Voice notes stop at 2 minutes.',
  'wa.media.micDenied': 'Allow the microphone for this site to record a voice note.',
  'wa.media.micFailed': "Couldn't start the microphone. Check it is connected and try again.",
  'wa.media.starting': 'Starting the microphone…',
} as const;
