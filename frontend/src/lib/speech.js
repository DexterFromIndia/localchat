// Speech helpers: microphone capture -> 16 kHz mono WAV for Whisper, and
// markdown -> speakable, chunked text for browser text-to-speech.

const MIC_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

export function pickMicMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of MIC_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function micSupported() {
  return Boolean(
    typeof navigator !== 'undefined'
    && navigator.mediaDevices?.getUserMedia
    && typeof window !== 'undefined'
    && 'MediaRecorder' in window,
  );
}

function encodeWav16(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Decode a recorded blob (webm/opus, mp4, …) and re-encode it as 16 kHz mono
 * PCM WAV — the format Whisper (especially whisper.cpp) wants, without
 * requiring ffmpeg on the server.
 */
export async function blobToWav16k(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const decodeCtx = new Ctx();
  try {
    try { await decodeCtx.resume(); } catch { /* decoding works suspended too */ }
    const decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    return encodeWav16(rendered.getChannelData(0), targetRate);
  } finally {
    decodeCtx.close().catch(() => {});
  }
}

/** Turn markdown into plain text that reads sensibly aloud. */
export function stripForSpeech(markdown) {
  if (!markdown) return '';
  let t = String(markdown);
  // Never read emoji aloud by name ("flexed biceps" for 💪) — drop them.
  t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu, ' ');
  t = t.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, ' ');
  t = t.replace(/```[\s\S]*?```/g, ' Code block omitted. ');
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  t = t.replace(/`([^`]*)`/g, '$1');
  t = t.replace(/\$\$[\s\S]*?\$\$/g, ' math omitted ');
  t = t.replace(/\$([^$]*)\$/g, '$1');
  t = t.replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, ' '); // table separator rows
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  t = t.replace(/^\s*>\s?/gm, '');
  t = t.replace(/^\s*[-*+]\s+/gm, '');
  t = t.replace(/(\*\*|__)([\s\S]*?)\1/g, '$2');
  t = t.replace(/[*_~>|]/g, ' ');
  t = t.replace(/https?:\/\/\S+/g, 'link');
  return t.replace(/\s+/g, ' ').trim();
}

/**
 * Split speakable text into utterance-sized chunks. Some browsers pause or
 * cancel very long single utterances, so queue short sentence-sized ones.
 */
export function splitForSpeech(text, maxChars = 180) {
  const plain = (text || '').trim();
  if (!plain) return [];
  const sentences = plain.match(/[^.!?\n]+[.!?]+["')\]]*\s*|[^.!?\n]+$/g) || [plain];
  const chunks = [];
  let current = '';
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (sentence.length > maxChars) {
      if (current) { chunks.push(current); current = ''; }
      for (let i = 0; i < sentence.length; i += maxChars) {
        chunks.push(sentence.slice(i, i + maxChars).trim());
      }
      continue;
    }
    if ((current ? `${current} ` : '').length + sentence.length > maxChars) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

export function ttsSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}
