const express = require('express');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { upload, createUploader } = require('../utils/uploads');
const persistentFileStorage = require('../services/persistentFileStorage');
const { limiters } = require('../infrastructure/rateLimit/rateLimiters');
const { createRepositories } = require('../repositories');
const { createAuthAccountService } = require('../services/authAccountService');

const documentUpload = createUploader(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']);
const router = express.Router();

const getService = () => createAuthAccountService({
  getRepos: () => createRepositories(),
  storage: persistentFileStorage,
});

router.post('/signup', limiters.signup, async (req, res) => {
  const { status, body } = await getService().signup(req.body || {});
  return res.status(status).json(body);
});

router.post('/login', limiters.login, async (req, res) => {
  const { status, body } = await getService().login(req.body || {}, res);
  return res.status(status).json(body);
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const { status, body } = await getService().getMe(req.user.id);
    return res.status(status).json(body);
  } catch (e) {
    return res.status(500).json({ msg: 'Error loading profile', error: String(e && e.message ? e.message : e) });
  }
});

router.put('/me', requireAuth, async (req, res) => {
  try {
    const { status, body } = await getService().updateMe(req.user.id, req.body || {});
    return res.status(status).json(body);
  } catch (e) {
    return res.status(500).json({ msg: 'Error updating profile', error: String(e && e.message ? e.message : e) });
  }
});

router.post('/me/photo', requireAuth, upload.single('photo'), async (req, res) => {
  const { status, body } = await getService().uploadProfileFile(req.user.id, req.file, { kind: 'photo' });
  return res.status(status).json(body);
});

router.post('/me/license', requireAuth, documentUpload.single('license'), async (req, res) => {
  const { status, body } = await getService().uploadProfileFile(req.user.id, req.file, { kind: 'license' });
  return res.status(status).json(body);
});

router.get('/me/license/access', requireAuth, async (req, res) => {
  try {
    const { status, body } = await getService().getLicenseAccessUrl(req.user.id);
    return res.status(status).json(body);
  } catch (e) {
    return res.status(500).json({ msg: 'Error generating license access link', error: String(e && e.message ? e.message : e) });
  }
});

router.delete('/me/license', requireAuth, async (req, res) => {
  try {
    const { status, body } = await getService().deleteLicense(req.user.id);
    return res.status(status).json(body);
  } catch (e) {
    return res.status(500).json({ msg: 'Error deleting license document', error: String(e && e.message ? e.message : e) });
  }
});

router.post('/google', limiters.login, async (req, res) => {
  const { status, body } = await getService().googleLogin(req.body || {}, res);
  return res.status(status).json(body);
});

router.post('/forgot-password', limiters.otp, async (req, res) => {
  const { status, body } = await getService().forgotPassword(req.body || {});
  return res.status(status).json(body);
});

router.post('/verify-otp', limiters.otp, async (req, res) => {
  const { status, body } = await getService().verifyOtp(req.body || {});
  return res.status(status).json(body);
});

router.post('/reset-password', limiters.otp, async (req, res) => {
  const { status, body } = await getService().resetPassword(req.body || {});
  return res.status(status).json(body);
});

router.get('/session', requireAuth, async (req, res) => {
  const { status, body } = await getService().refreshSession(req);
  return res.status(status).json(body);
});

router.post('/logout', optionalAuth, async (req, res) => {
  const { status, body } = await getService().logout(req, res);
  return res.status(status).json(body);
});

module.exports = router;
