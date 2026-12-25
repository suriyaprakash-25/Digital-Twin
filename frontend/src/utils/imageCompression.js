export const MAX_UPLOAD_BYTES = 4.5 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = '4.5 MB';

export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const DEFAULT_MAX_BYTES = 4 * 1024 * 1024; // Stay safely under Vercel's 4.5 MB proxy limit & backend's 5 MB limit
const DEFAULT_MAX_DIMENSION = 1920;
const DEFAULT_QUALITIES = [0.85, 0.72, 0.6, 0.5];
const COMPRESSIBLE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/x-png',
  'image/webp',
]);

function replaceExtension(name, ext) {
  const safe = String(name || 'photo');
  const dot = safe.lastIndexOf('.');
  return `${dot > 0 ? safe.slice(0, dot) : safe}${ext}`;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

/**
 * Compresses large JPEG/PNG/WebP images client-side using HTMLCanvas so uploads
 * stay safely below Vercel's 4.5 MB proxy limit and the backend's 5 MB limit.
 * Already-small files, GIFs, HEIC/HEIF, and non-images are returned untouched.
 * If compression fails for any reason, the original file is returned safely.
 */
export async function compressImageFile(
  file,
  {
    maxBytes = DEFAULT_MAX_BYTES,
    maxDimension = DEFAULT_MAX_DIMENSION,
    qualities = DEFAULT_QUALITIES,
  } = {},
) {
  if (!file || typeof file.size !== 'number') return file;
  const mime = String(file.type || '').toLowerCase();
  if (!COMPRESSIBLE_TYPES.has(mime)) return file;
  if (file.size <= maxBytes) return file;
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return file;
  }

  let bitmap = null;
  try {
    let source;
    let srcWidth;
    let srcHeight;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      source = bitmap;
      srcWidth = bitmap.width;
      srcHeight = bitmap.height;
    } else {
      const img = await loadImage(file);
      source = img;
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
    }

    if (!srcWidth || !srcHeight) return file;

    const outputType = mime === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const outputExt = outputType === 'image/webp' ? '.webp' : '.jpg';

    let scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    let bestBlob = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const width = Math.max(1, Math.round(srcWidth * scale));
      const height = Math.max(1, Math.round(srcHeight * scale));
      canvas.width = width;
      canvas.height = height;

      if (outputType === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
      ctx.drawImage(source, 0, 0, width, height);

      for (const quality of qualities) {
        const blob = await canvasToBlob(canvas, outputType, quality);
        if (!blob) continue;
        if (!bestBlob || blob.size < bestBlob.size) {
          bestBlob = blob;
        }
        if (blob.size <= maxBytes) {
          return new File([blob], replaceExtension(file.name, outputExt), {
            type: outputType,
            lastModified: Date.now(),
          });
        }
      }

      scale *= 0.75;
    }

    if (bestBlob && bestBlob.size < file.size) {
      return new File([bestBlob], replaceExtension(file.name, outputExt), {
        type: outputType,
        lastModified: Date.now(),
      });
    }

    return file;
  } catch {
    return file;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}
