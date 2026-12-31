/**
 * Account management and authentication workflow service (signup, login, profile, OTP, OAuth, sessions).
 */
const { ObjectId } = require('mongodb');
const { asString, normalizeEmail } = require('../core/text');
const { AUTH, TIME } = require('../core/constants');
const { logger } = require('./logger');
const { normalizeRole, normalizePublicRole, invalidateAuthUser } = require('../middleware/auth');
const auth = require('./authService');

const OTP_REQUESTS_PER_HOUR = 3;
const GENERIC_LOGIN_ERROR = 'Invalid email or password';
const GENERIC_OTP_RESPONSE = 'If an account exists for this email, an OTP has been sent.';
const GOOGLE_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';
const GOOGLE_TIMEOUT_MS = 8 * TIME.SECOND_MS;
const VALID_GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const RESET_PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,128}$/;

async function fetchGoogleTokenInfo(credential) {
  const { createResilientClient } = require('../infrastructure/http/resilientHttp');
  const http = createResilientClient('google-oauth', { timeoutMs: GOOGLE_TIMEOUT_MS });
  const response = await http.get(GOOGLE_TOKENINFO_URL, { params: { id_token: credential } });
  return response.data;
}

function makeHttpResponse(status, body) {
  return { status, body };
}

function errBody(msg, code) {
  return code ? { success: false, msg, message: msg, code } : { success: false, msg, message: msg };
}

function createAuthAccountService({ repos, getRepos, storage, now = () => new Date() }) {
  const resolveRepos = () => repos || getRepos();

  async function signup(body = {}) {
    const name = asString(body.name, { maxLength: 100 });
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!name || !email || !password) return makeHttpResponse(400, errBody('All fields are required', 'VALIDATION_ERROR'));
    if (!auth.isValidEmail(email)) return makeHttpResponse(400, errBody('Please enter a valid email address.', 'VALIDATION_ERROR'));
    if (auth.isBlockedEmailDomain(email)) {
      return makeHttpResponse(400, errBody('Registration with dummy or disposable email domains is not allowed.', 'VALIDATION_ERROR'));
    }
    if (!auth.isStrongPassword(password)) return makeHttpResponse(400, errBody(auth.PASSWORD_POLICY_MESSAGE, 'WEAK_PASSWORD'));
    if (body.termsAccepted !== true || body.privacyAccepted !== true) {
      return makeHttpResponse(400, errBody('You must accept the Terms & Conditions and Privacy Policy before registration.', 'VALIDATION_ERROR'));
    }

    const r = resolveRepos();
    if (await r.users.findByEmailExactOrLower(email)) {
      return makeHttpResponse(400, errBody('User already exists with this email', 'EMAIL_TAKEN'));
    }

    try {
      await r.users.createUser({
        name,
        email,
        password: await auth.hashPassword(password),
        role: normalizePublicRole(body.role),
        tokenVersion: 0,
        createdAt: now(),
        ...auth.legalAcceptanceFields(),
      });
      return makeHttpResponse(201, { success: true, msg: 'User created successfully', message: 'User created successfully' });
    } catch (e) {
      if (e && e.code === 11000) return makeHttpResponse(400, errBody('User already exists with this email', 'EMAIL_TAKEN'));
      logger.error('Signup failed', { error: e.message });
      return makeHttpResponse(500, errBody('Error creating user'));
    }
  }

  async function login(body = {}, res) {
    const { email, password, termsAccepted, privacyAccepted } = body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return makeHttpResponse(400, errBody('Email and password are required', 'VALIDATION_ERROR'));
    }
    if (termsAccepted !== true || privacyAccepted !== true) {
      return makeHttpResponse(400, errBody('You must accept the Terms & Conditions and Privacy Policy before signing in.', 'VALIDATION_ERROR'));
    }

    const r = resolveRepos();
    const user = await r.users.findByEmailExactOrLower(email);
    if (!user || !(await auth.verifyPassword(password, user.password)) || user.isDisabled === true) {
      return makeHttpResponse(401, errBody(GENERIC_LOGIN_ERROR, 'INVALID_CREDENTIALS'));
    }

    if (user.termsAccepted !== true || user.privacyAccepted !== true) {
      await r.users.updateFieldsById(user._id, auth.legalAcceptanceFields(now()));
    }

    return makeHttpResponse(200, {
      msg: 'Login successful',
      token: auth.startSession(res, user, normalizeRole),
      user: auth.toUserView(user, normalizeRole),
    });
  }

  async function getMe(userId) {
    const user = await resolveRepos().users.findByIdRaw(new ObjectId(String(userId)));
    if (!user) return makeHttpResponse(404, { msg: 'User not found' });
    return makeHttpResponse(200, {
      id: String(user._id),
      name: user.name || '',
      email: user.email || '',
      role: normalizeRole(user.role),
      phone: user.phone || '',
      city: user.city || '',
      bio: user.bio || '',
      photoUrl: user.photoUrl || null,
      licenseDocumentUrl: user.licenseDocumentUrl || null,
      createdAt: user.createdAt || null,
      updatedAt: user.updatedAt || null,
    });
  }

  async function updateMe(userId, body = {}) {
    const { name, email, phone, city, bio } = body;
    if (!name || !email) return makeHttpResponse(400, { msg: 'Name and email are required' });

    const r = resolveRepos();
    const currentUser = await r.users.findByIdRaw(new ObjectId(String(userId)));
    if (!currentUser) return makeHttpResponse(404, { msg: 'User not found' });

    const normalizedEmail = String(email).trim().toLowerCase();
    const conflict = await r.users.findByEmailConflict(normalizedEmail, currentUser._id);
    if (conflict) return makeHttpResponse(400, { msg: 'Another user already uses this email' });

    const update = {
      name: String(name).trim(),
      email: normalizedEmail,
      phone: phone ? String(phone).trim() : '',
      city: city ? String(city).trim() : '',
      bio: bio ? String(bio).trim().slice(0, 500) : '',
      updatedAt: now(),
    };
    await r.users.updateFieldsById(currentUser._id, update);

    return makeHttpResponse(200, {
      msg: 'Profile updated successfully',
      user: {
        id: String(currentUser._id),
        role: normalizeRole(currentUser.role),
        photoUrl: currentUser.photoUrl || null,
        licenseDocumentUrl: currentUser.licenseDocumentUrl || null,
        createdAt: currentUser.createdAt || null,
        ...update,
      },
    });
  }

  async function uploadProfileFile(userId, file, { kind }) {
    const isPhoto = kind === 'photo';
    if (!file) {
      return makeHttpResponse(400, { msg: isPhoto ? 'No photo uploaded' : 'No license document uploaded' });
    }

    const r = resolveRepos();
    let persisted = null;
    let stored = false;

    try {
      const user = await r.users.findByIdRaw(new ObjectId(String(userId)));
      if (!user) {
        storage.removeTemporaryFile(file);
        return makeHttpResponse(404, { msg: 'User not found' });
      }

      persisted = await storage.persistUploadedFile(file, {
        folder: isPhoto ? 'driveportz/users/profile' : 'driveportz/users/licenses',
        resourceType: isPhoto ? 'image' : 'auto',
        deliveryType: isPhoto ? 'upload' : 'authenticated',
      });

      const uploadedAt = now();
      const updateFields = isPhoto
        ? {
          photoUrl: persisted.url,
          photoStorageProvider: persisted.storageProvider,
          photoStorageKey: persisted.storageKey,
          photoResourceType: persisted.resourceType || 'image',
          updatedAt: uploadedAt,
        }
        : {
          licenseDocumentUrl: persisted.url,
          licenseStorageProvider: persisted.storageProvider,
          licenseStorageKey: persisted.storageKey,
          licenseResourceType: persisted.resourceType || 'auto',
          licenseDeliveryType: persisted.deliveryType || 'authenticated',
          licenseFormat: persisted.format || null,
          licenseConsentAt: uploadedAt,
          updatedAt: uploadedAt,
        };

      await r.users.updateFieldsById(user._id, updateFields);
      stored = true;

      const prevUrl = isPhoto ? user.photoUrl : user.licenseDocumentUrl;
      if (prevUrl && prevUrl !== persisted.url) {
        await storage.deletePersistedFile({
          url: prevUrl,
          storageProvider: isPhoto ? user.photoStorageProvider : user.licenseStorageProvider,
          storageKey: isPhoto ? user.photoStorageKey : user.licenseStorageKey,
          resourceType: (isPhoto ? user.photoResourceType : user.licenseResourceType) || 'image',
          deliveryType: isPhoto ? 'upload' : (user.licenseDeliveryType || 'upload'),
        });
      }

      return makeHttpResponse(
        200,
        isPhoto ? { msg: 'Photo uploaded', photoUrl: persisted.url } : { msg: 'License uploaded', licenseDocumentUrl: persisted.url },
      );
    } catch (e) {
      if (!stored && persisted) await storage.deletePersistedFile(persisted);
      if (!persisted) storage.removeTemporaryFile(file);
      console.error(isPhoto ? 'Profile photo upload failed:' : 'License upload failed:', e.message);
      return makeHttpResponse(500, { msg: isPhoto ? 'Error uploading photo' : 'Error uploading license' });
    }
  }

  async function getLicenseAccessUrl(userId) {
    const user = await resolveRepos().users.findByIdRaw(new ObjectId(String(userId)));
    if (!user) return makeHttpResponse(404, { msg: 'User not found' });
    if (!user.licenseDocumentUrl) return makeHttpResponse(404, { msg: 'No license document uploaded' });
    const access = storage.generateSignedAccessUrl({
      url: user.licenseDocumentUrl,
      storageProvider: user.licenseStorageProvider,
      storageKey: user.licenseStorageKey,
      resourceType: user.licenseResourceType || 'image',
      deliveryType: user.licenseDeliveryType || 'upload',
      format: user.licenseFormat || null,
    });
    if (!access?.url) return makeHttpResponse(404, { msg: 'License document unavailable' });
    return makeHttpResponse(200, access);
  }

  async function deleteLicense(userId) {
    const r = resolveRepos();
    const user = await r.users.findByIdRaw(new ObjectId(String(userId)));
    if (!user) return makeHttpResponse(404, { msg: 'User not found' });
    if (user.licenseDocumentUrl || user.licenseStorageKey) {
      await storage.deletePersistedFile({
        url: user.licenseDocumentUrl,
        storageProvider: user.licenseStorageProvider,
        storageKey: user.licenseStorageKey,
        resourceType: user.licenseResourceType || 'image',
        deliveryType: user.licenseDeliveryType || 'upload',
      });
    }
    await r.users.updateFieldsById(user._id, {
      licenseDocumentUrl: null,
      licenseStorageProvider: null,
      licenseStorageKey: null,
      licenseResourceType: null,
      licenseDeliveryType: null,
      licenseFormat: null,
      licenseConsentAt: null,
      updatedAt: now(),
    });
    return makeHttpResponse(200, { msg: 'License document permanently deleted' });
  }

  async function googleLogin(body = {}, res) {
    const { credential, role, termsAccepted, privacyAccepted } = body;
    if (typeof credential !== 'string' || !credential) {
      return makeHttpResponse(400, errBody('Google credential token is required', 'VALIDATION_ERROR'));
    }

    let googlePayload;
    try {
      googlePayload = await fetchGoogleTokenInfo(credential);
    } catch (err) {
      logger.warn('Google token verification failed', { error: err.message });
      return makeHttpResponse(401, errBody('Google authentication failed', 'GOOGLE_AUTH_FAILED'));
    }

    const expectedClientId = process.env.GOOGLE_CLIENT_ID;
    if (expectedClientId && googlePayload.aud !== expectedClientId) {
      return makeHttpResponse(401, errBody('Token audience mismatch. Unrecognized client ID.', 'GOOGLE_AUDIENCE_MISMATCH'));
    }
    if (googlePayload.iss && !VALID_GOOGLE_ISSUERS.has(googlePayload.iss)) {
      return makeHttpResponse(401, errBody('Untrusted token issuer', 'GOOGLE_ISSUER_INVALID'));
    }

    const emailVerified = googlePayload.email_verified === true || googlePayload.email_verified === 'true';
    if (!googlePayload.email || !emailVerified) {
      return makeHttpResponse(401, errBody('Google account email is not verified', 'GOOGLE_EMAIL_UNVERIFIED'));
    }

    const email = normalizeEmail(googlePayload.email);
    const photoUrl = googlePayload.picture || null;
    const r = resolveRepos();

    if (termsAccepted !== true || privacyAccepted !== true) {
      return makeHttpResponse(400, errBody('You must accept the Terms & Conditions and Privacy Policy before signing in.', 'VALIDATION_ERROR'));
    }

    let user = await r.users.findByEmailExactOrLower(email);
    const isNewUser = !user;
    if (isNewUser) {
      user = {
        name: asString(googlePayload.name || googlePayload.given_name, { maxLength: 100 }) || 'Google User',
        email,
        password: await auth.randomPasswordHash(),
        role: normalizePublicRole(role),
        photoUrl,
        tokenVersion: 0,
        createdAt: now(),
        ...auth.legalAcceptanceFields(now()),
      };
      try {
        const result = await r.users.createUser(user);
        user._id = result.insertedId;
      } catch (e) {
        if (!e || e.code !== 11000) throw e;
        user = await r.users.findByEmailExactOrLower(email);
      }
    } else if (user.termsAccepted !== true || user.privacyAccepted !== true) {
      await r.users.updateFieldsById(user._id, auth.legalAcceptanceFields(now()));
    }
    if (user.isDisabled === true) {
      return makeHttpResponse(401, errBody(GENERIC_LOGIN_ERROR, 'INVALID_CREDENTIALS'));
    }

    return makeHttpResponse(200, {
      msg: isNewUser ? 'Signup successful' : 'Login successful',
      token: auth.startSession(res, user, normalizeRole),
      user: auth.toUserView(user, normalizeRole, { photoUrl }),
    });
  }

  async function forgotPassword(body = {}) {
    const email = normalizeEmail(body.email);
    if (!auth.isValidEmail(email)) return makeHttpResponse(400, errBody('Valid email format required', 'VALIDATION_ERROR'));

    try {
      const r = resolveRepos();
      const user = await r.users.findByEmailExactOrLower(email);
      if (!user) return makeHttpResponse(200, { success: true, message: GENERIC_OTP_RESPONSE });

      const windowStart = Date.now() - TIME.HOUR_MS;
      let requestCount = user.otpRequestCount || 0;
      let requestWindow = user.otpRequestWindow || Date.now();
      if (requestWindow < windowStart) {
        requestCount = 0;
        requestWindow = Date.now();
      }
      if (requestCount >= OTP_REQUESTS_PER_HOUR) {
        return makeHttpResponse(429, errBody('Maximum OTP requests reached. Please try again after an hour.', 'OTP_REQUEST_LIMIT'));
      }

      const otp = auth.generateOtp();
      await r.users.updateFieldsById(
        user._id,
        {
          otpHash: auth.hashOtp(otp),
          otpExpiry: new Date(Date.now() + AUTH.OTP_TTL_MS),
          otpRequestCount: requestCount + 1,
          otpRequestWindow: requestWindow,
          otpAttempts: 0,
        },
        { $unset: { otp: '' } },
      );

      const { sendOtpEmail } = require('./emailService');
      await sendOtpEmail(user.email, otp);
      return makeHttpResponse(200, { success: true, message: GENERIC_OTP_RESPONSE });
    } catch (error) {
      logger.error('Error in forgot-password', { error: error.message });
      return makeHttpResponse(500, errBody('Server error while processing forgot password'));
    }
  }

  async function checkOtp(r, email, otp) {
    const user = await r.users.findByEmailExactOrLower(email);
    if (!user || (!user.otpHash && !user.otp)) return { ok: false, status: 400, msg: 'Invalid or expired OTP.' };
    if ((user.otpAttempts || 0) >= AUTH.OTP_MAX_ATTEMPTS) {
      return { ok: false, status: 429, msg: 'Maximum OTP attempts reached. Please request a new OTP.' };
    }
    if (auth.isOtpExpired(user)) return { ok: false, status: 400, msg: 'OTP expired.' };
    if (!auth.otpMatches(user, otp)) {
      await r.users.incrementOtpAttempt(user._id);
      return { ok: false, status: 400, msg: 'Invalid OTP.' };
    }
    return { ok: true, user };
  }

  async function verifyOtp(body = {}) {
    const { email, otp } = body;
    if (!email || !otp) return makeHttpResponse(400, errBody('Email and OTP are required', 'VALIDATION_ERROR'));
    try {
      const result = await checkOtp(resolveRepos(), email, otp);
      if (!result.ok) return makeHttpResponse(result.status, { success: false, msg: result.msg, message: result.msg });
      return makeHttpResponse(200, { success: true, msg: 'OTP verified successfully.' });
    } catch (error) {
      logger.error('Error in verify-otp', { error: error.message });
      return makeHttpResponse(500, errBody('Server error while verifying OTP'));
    }
  }

  async function resetPassword(body = {}) {
    const { email, otp, newPassword } = body;
    if (!email || !otp || !newPassword) {
      return makeHttpResponse(400, errBody('Email, OTP, and new password are required', 'VALIDATION_ERROR'));
    }
    if (typeof newPassword !== 'string' || !RESET_PASSWORD_PATTERN.test(newPassword)) {
      return makeHttpResponse(
        400,
        errBody(
          'Password must be at least 8 characters long, include one uppercase letter, one lowercase letter, one number, and one special character.',
          'WEAK_PASSWORD',
        ),
      );
    }

    try {
      const r = resolveRepos();
      const result = await checkOtp(r, email, otp);
      if (!result.ok) return makeHttpResponse(result.status, { success: false, msg: result.msg, message: result.msg });

      await r.users.updateFieldsById(
        result.user._id,
        { password: await auth.hashPassword(newPassword), passwordChangedAt: now() },
        { $inc: { tokenVersion: 1 }, $unset: { otp: '', otpHash: '', otpExpiry: '', otpAttempts: '' } },
      );
      await invalidateAuthUser(result.user._id);
      return makeHttpResponse(200, { success: true, message: 'Password updated successfully.' });
    } catch (error) {
      logger.error('Error in reset-password', { error: error.message });
      return makeHttpResponse(500, errBody('Server error while resetting password'));
    }
  }

  async function refreshSession(req) {
    if (req.auth && req.auth.tokenType === auth.TOKEN_TYPE.ACCESS) {
      return makeHttpResponse(401, errBody('Session expired. Please sign in again.', 'SESSION_REQUIRED'));
    }
    const user = await resolveRepos().users.findSessionUser(new ObjectId(req.user.id));
    if (!user) return makeHttpResponse(401, errBody('Missing or invalid token', 'UNAUTHENTICATED'));
    return makeHttpResponse(200, {
      success: true,
      token: auth.issueToken(user, normalizeRole, { type: auth.TOKEN_TYPE.ACCESS }),
      user: auth.toUserView(user, normalizeRole),
    });
  }

  async function logout(req, res) {
    if (req.user && req.body && req.body.allDevices === true) {
      await resolveRepos().users.bumpTokenVersion(new ObjectId(req.user.id));
      await invalidateAuthUser(req.user.id);
    }
    auth.endSession(res);
    return makeHttpResponse(200, { success: true, message: 'Signed out' });
  }

  return {
    signup,
    login,
    getMe,
    updateMe,
    uploadProfileFile,
    getLicenseAccessUrl,
    deleteLicense,
    googleLogin,
    forgotPassword,
    verifyOtp,
    resetPassword,
    refreshSession,
    logout,
  };
}

module.exports = { createAuthAccountService };
