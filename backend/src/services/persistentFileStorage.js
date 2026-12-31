const fs = require('fs');
const path = require('path');
const cloudinary = require('cloudinary').v2;
const { loadConfig } = require('../config');
const { removeUploadByUrl } = require('../utils/uploads');

let configuredSignature = null;

function getCloudinaryConfig() {
  const config = loadConfig();
  return config.cloudinary || {};
}

function isCloudinaryConfigured() {
  const cfg = getCloudinaryConfig();
  return Boolean(cfg.cloudName && cfg.apiKey && cfg.apiSecret);
}

function ensureCloudinaryConfigured() {
  const cfg = getCloudinaryConfig();
  if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) {
    throw new Error('Cloudinary storage is not fully configured. CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are required.');
  }

  const signature = `${cfg.cloudName}:${cfg.apiKey}:${cfg.apiSecret}`;
  if (configuredSignature !== signature) {
    cloudinary.config({
      cloud_name: cfg.cloudName,
      api_key: cfg.apiKey,
      api_secret: cfg.apiSecret,
      secure: true
    });
    configuredSignature = signature;
  }

  return cfg;
}

function removeTemporaryFile(file) {
  if (!file?.path) return;
  try {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
  } catch (error) {
    console.warn('Temporary upload cleanup failed:', error.message);
  }
}

function parseCloudinaryImageUrl(url) {
  if (!url) return null;
  try {
    const parsed = new URL(String(url));
    if (parsed.hostname !== 'res.cloudinary.com') return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    const uploadIndex = segments.indexOf('upload');
    if (uploadIndex < 1 || uploadIndex >= segments.length - 1) return null;

    const resourceType = segments[uploadIndex - 1];
    if (!['image', 'video'].includes(resourceType)) return null;

    let assetSegments = segments.slice(uploadIndex + 1);
    if (assetSegments[0] && /^v\d+$/.test(assetSegments[0])) {
      assetSegments = assetSegments.slice(1);
    }
    if (assetSegments.length === 0) return null;

    const finalSegment = assetSegments[assetSegments.length - 1];
    assetSegments[assetSegments.length - 1] = finalSegment.replace(/\.[^.]+$/, '');

    return {
      storageProvider: 'cloudinary',
      storageKey: decodeURIComponent(assetSegments.join('/')),
      resourceType
    };
  } catch {
    return null;
  }
}

const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;

/**
 * Persist a multer disk upload. In production Cloudinary is mandatory; in
 * development a local /uploads URL remains available for offline development.
 * Sensitive citizen/vehicle documents should pass `deliveryType: 'authenticated'`.
 */
async function persistUploadedFile(file, { folder = 'driveportz', resourceType = 'auto', deliveryType = 'upload' } = {}) {
  if (!file) return null;

  if (isCloudinaryConfigured()) {
    ensureCloudinaryConfigured();
    try {
      const uploadOptions = {
        folder,
        resource_type: resourceType,
      };
      if (deliveryType && deliveryType !== 'upload') {
        uploadOptions.type = deliveryType;
      }
      const result = await cloudinary.uploader.upload(file.path, uploadOptions);

      return {
        url: result.secure_url,
        storageProvider: 'cloudinary',
        storageKey: result.public_id,
        resourceType: result.resource_type || resourceType,
        deliveryType: result.type || deliveryType || 'upload',
        format: result.format || null,
        bytes: result.bytes || file.size || null,
        originalName: file.originalname || null,
        mimeType: file.mimetype || null
      };
    } catch (error) {
      console.error('Cloudinary upload failed:', {
        message: error?.message,
        httpCode: error?.http_code,
        folder,
        resourceType,
        deliveryType,
        mimeType: file.mimetype,
      });
      throw error;
    } finally {
      removeTemporaryFile(file);
    }
  }

  if ((process.env.NODE_ENV || 'development').toLowerCase() === 'production') {
    removeTemporaryFile(file);
    throw new Error('Persistent file storage is unavailable in production because Cloudinary is not configured.');
  }

  return {
    url: `/uploads/${file.filename || path.basename(file.path)}`,
    storageProvider: 'local',
    storageKey: file.filename || path.basename(file.path),
    resourceType: resourceType === 'auto' ? null : resourceType,
    deliveryType: deliveryType || 'upload',
    format: null,
    bytes: file.size || null,
    originalName: file.originalname || null,
    mimeType: file.mimetype || null
  };
}

/**
 * Persist multiple uploads as one logical operation. If any upload fails,
 * already-persisted objects are deleted and any remaining temporary files are
 * cleaned up so callers never receive a partially persisted gallery/batch.
 */
async function persistUploadedFiles(files = [], options = {}) {
  const inputFiles = Array.isArray(files) ? files : [];
  const persisted = [];

  try {
    for (const file of inputFiles) {
      const asset = await persistUploadedFile(file, options);
      if (asset) persisted.push(asset);
    }
    return persisted;
  } catch (error) {
    for (const file of inputFiles) removeTemporaryFile(file);
    await Promise.allSettled(persisted.map((asset) => deletePersistedFile(asset)));
    throw error;
  }
}

/**
 * Generates a short-lived signed download URL for authenticated Cloudinary documents.
 * Legacy documents uploaded with public delivery fall back cleanly to their stored URL.
 */
function generateSignedAccessUrl({
  url,
  storageProvider,
  storageKey,
  resourceType = 'image',
  deliveryType = 'upload',
  format = null,
  expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
} = {}) {
  const isProtected = storageProvider === 'cloudinary'
    && Boolean(storageKey)
    && deliveryType === 'authenticated';

  if (isProtected && isCloudinaryConfigured()) {
    ensureCloudinaryConfigured();
    const resolvedResourceType = resourceType === 'auto' ? 'image' : (resourceType || 'image');
    const resolvedFormat = resolvedResourceType === 'raw' ? '' : (format || '');
    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const signedUrl = cloudinary.utils.private_download_url(storageKey, resolvedFormat, {
      resource_type: resolvedResourceType,
      type: 'authenticated',
      expires_at: expiresAt,
    });
    return { url: signedUrl, expiresInSeconds, protected: true };
  }

  if (!url) return null;
  return { url, expiresInSeconds: null, protected: false };
}

async function deletePersistedFile({ url, storageProvider, storageKey, resourceType = 'image', deliveryType = 'upload' } = {}) {
  const parsedCloudinary = !storageKey ? parseCloudinaryImageUrl(url) : null;
  const provider = storageProvider || parsedCloudinary?.storageProvider;
  const key = storageKey || parsedCloudinary?.storageKey;
  const resolvedResourceType = resourceType || parsedCloudinary?.resourceType || 'image';

  if (provider === 'cloudinary' && key) {
    ensureCloudinaryConfigured();
    try {
      const destroyOptions = {
        resource_type: resolvedResourceType === 'auto' ? 'image' : resolvedResourceType,
        invalidate: true,
      };
      if (deliveryType && deliveryType !== 'upload') {
        destroyOptions.type = deliveryType;
      }
      await cloudinary.uploader.destroy(key, destroyOptions);
    } catch (error) {
      console.warn('Cloudinary delete failed:', error.message);
    }
    return;
  }

  if (url && (url.startsWith('/uploads/') || url.includes('/uploads/'))) {
    removeUploadByUrl(url);
  }
}

module.exports = {
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  isCloudinaryConfigured,
  ensureCloudinaryConfigured,
  parseCloudinaryImageUrl,
  persistUploadedFile,
  persistUploadedFiles,
  generateSignedAccessUrl,
  deletePersistedFile,
  removeTemporaryFile
};
