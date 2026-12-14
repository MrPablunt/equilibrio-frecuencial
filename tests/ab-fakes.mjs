// Fakes mínimos de Web Audio y MediaRecorder para probar la captura del fragmento A/B
// sin navegador: el codificador solo tiene que devolver bytes y respetar la forma de la API.

export const CLIP_BYTES = new Uint8Array([111, 112, 117, 115, 45, 102, 114, 97, 109, 101]);

export function installAbFakes({ supported = true, payload = CLIP_BYTES, stopAfterMs = 3 } = {}) {
  const started = [];
  const recorders = [];
  const contexts = [];

  class FakeSource {
    constructor() {
      this.buffer = null;
      this.onended = null;
    }

    connect(destination) {
      return destination;
    }

    disconnect() {}

    start(_when, _offset, duration) {
      started.push(duration);
      setTimeout(() => this.onended?.(), stopAfterMs);
    }

    stop() {}
  }

  class FakeAudioContext {
    constructor(options) {
      this.sampleRate = options?.sampleRate ?? 48000;
      this.currentTime = 0;
      this.state = 'running';
      this.created = [];
      contexts.push(this);
    }

    resume() {
      return Promise.resolve();
    }

    close() {
      this.closed = true;
      return Promise.resolve();
    }

    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      const buffer = {
        length,
        sampleRate,
        numberOfChannels: channels,
        getChannelData: (channel) => data[channel],
        copyToChannel: () => {},
      };
      this.created.push(buffer);
      return buffer;
    }

    createBufferSource() {
      return new FakeSource();
    }

    createMediaStreamDestination() {
      return { stream: { id: `stream-${contexts.length}` } };
    }
  }

  class FakeMediaRecorder {
    static isTypeSupported(type) {
      return supported ? type.startsWith('audio/webm') : false;
    }

    constructor(stream, options) {
      this.stream = stream;
      this.options = options;
      this.state = 'inactive';
      this.mimeType = options?.mimeType ?? '';
      this.ondataavailable = null;
      this.onstop = null;
      this.onerror = null;
      recorders.push(this);
    }

    start() {
      this.state = 'recording';
    }

    requestData() {
      this.ondataavailable?.({ data: new Blob([payload], { type: 'audio/webm' }) });
    }

    stop() {
      if (this.state !== 'recording') throw new Error('inactive');
      this.state = 'inactive';
      this.requestData();
      this.onstop?.();
    }
  }

  globalThis.MediaRecorder = FakeMediaRecorder;
  globalThis.window = globalThis.window ?? {};
  globalThis.window.AudioContext = FakeAudioContext;

  return { started, recorders, contexts, FakeAudioContext };
}

export function uninstallAbFakes() {
  delete globalThis.MediaRecorder;
  if (globalThis.window) {
    delete globalThis.window.AudioContext;
    delete globalThis.window.webkitAudioContext;
  }
}

export function decodeBase64(text) {
  return Uint8Array.from(Buffer.from(text, 'base64'));
}
