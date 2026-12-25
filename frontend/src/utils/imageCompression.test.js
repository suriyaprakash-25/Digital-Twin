import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  compressImageFile,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_LABEL,
} from './imageCompression';

describe('compressImageFile', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns non-image files untouched', async () => {
    const pdf = new File([new Uint8Array(6 * 1024 * 1024)], 'doc.pdf', { type: 'application/pdf' });
    expect(await compressImageFile(pdf)).toBe(pdf);
  });

  it('returns GIF and HEIC files untouched', async () => {
    const gif = new File([new Uint8Array(6 * 1024 * 1024)], 'anim.gif', { type: 'image/gif' });
    const heic = new File([new Uint8Array(6 * 1024 * 1024)], 'phone.heic', { type: 'image/heic' });
    expect(await compressImageFile(gif)).toBe(gif);
    expect(await compressImageFile(heic)).toBe(heic);
  });

  it('returns already-small images untouched without touching canvas', async () => {
    const small = new File([new Uint8Array(100 * 1024)], 'small.jpg', { type: 'image/jpeg' });
    expect(await compressImageFile(small, { maxBytes: 4 * 1024 * 1024 })).toBe(small);
  });

  it('compresses oversized JPEG/PNG images down below maxBytes', async () => {
    const large = new File([new Uint8Array(6 * 1024 * 1024)], 'big-photo.png', { type: 'image/png' });
    const closeSpy = vi.fn();
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    const originalCreateObjectURL = URL.createObjectURL;

    globalThis.createImageBitmap = vi.fn().mockResolvedValue({ width: 4000, height: 3000, close: closeSpy });
    URL.createObjectURL = vi.fn(() => 'blob:mock');

    const fakeCtx = {
      fillStyle: '',
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    };
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => fakeCtx),
      toBlob: vi.fn((cb) => cb(new Blob([new Uint8Array(800 * 1024)], { type: 'image/jpeg' }))),
    };
    const createEl = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag) => (tag === 'canvas' ? fakeCanvas : createEl(tag)));

    try {
      const result = await compressImageFile(large, { maxBytes: 4 * 1024 * 1024, maxDimension: 1920 });
      expect(result).not.toBe(large);
      expect(result.name).toBe('big-photo.jpg');
      expect(result.type).toBe('image/jpeg');
      expect(result.size).toBe(800 * 1024);
      expect(fakeCanvas.width).toBe(1920);
      expect(fakeCanvas.height).toBe(1440);
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.createImageBitmap = originalCreateImageBitmap;
      URL.createObjectURL = originalCreateObjectURL;
    }
  });

  it('falls back to original file if decoding fails', async () => {
    const large = new File([new Uint8Array(6 * 1024 * 1024)], 'broken.jpg', { type: 'image/jpeg' });
    const originalCreateImageBitmap = globalThis.createImageBitmap;
    const originalCreateObjectURL = URL.createObjectURL;
    globalThis.createImageBitmap = vi.fn().mockRejectedValue(new Error('decode failed'));
    URL.createObjectURL = vi.fn(() => 'blob:mock');

    try {
      expect(await compressImageFile(large)).toBe(large);
    } finally {
      globalThis.createImageBitmap = originalCreateImageBitmap;
      URL.createObjectURL = originalCreateObjectURL;
    }
  });

  it('exports aligned upload size constants and human-readable formatter', () => {
    expect(MAX_UPLOAD_BYTES).toBe(4.5 * 1024 * 1024);
    expect(MAX_UPLOAD_LABEL).toBe('4.5 MB');
    expect(MAX_DOCUMENT_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_DOCUMENT_LABEL).toBe('10 MB');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
