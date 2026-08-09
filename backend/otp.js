/**
 * otp.js – OTP generation, storage, verification, and Fast2SMS integration
 */

const crypto = require('crypto');
const axios  = require('axios');

const OTP_SECRET = process.env.OTP_SECRET || 'invocer_default_secret';
const FAST2SMS_KEY = process.env.FAST2SMS_API_KEY || '';

// ── In-memory OTP store ──────────────────────────────────────────────────────
// Map<phone, { otp, expiresAt, attempts, sendCount, firstSendAt }>
const otpStore = new Map();

const OTP_EXPIRY_MS   = 5 * 60 * 1000;   // 5 minutes
const TOKEN_EXPIRY_MS = 10 * 60 * 1000;   // 10 minutes
const MAX_SENDS       = 5;                 // max OTP sends per phone per window
const RATE_WINDOW_MS  = 10 * 60 * 1000;   // 10 minute rate-limit window

/**
 * Generate a random 6-digit OTP string.
 */
function generateOTP() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * Store OTP for a phone number with expiry and rate limiting.
 * Returns { success, message } or throws on rate limit.
 */
function storeOTP(phone, otp) {
  const now = Date.now();
  const existing = otpStore.get(phone);

  // Rate limiting: max sends per window
  if (existing && existing.firstSendAt && (now - existing.firstSendAt) < RATE_WINDOW_MS) {
    if (existing.sendCount >= MAX_SENDS) {
      throw new Error('Too many OTP requests. Please try again after 10 minutes.');
    }
    otpStore.set(phone, {
      otp,
      expiresAt: now + OTP_EXPIRY_MS,
      attempts: 0,
      sendCount: existing.sendCount + 1,
      firstSendAt: existing.firstSendAt,
    });
  } else {
    otpStore.set(phone, {
      otp,
      expiresAt: now + OTP_EXPIRY_MS,
      attempts: 0,
      sendCount: 1,
      firstSendAt: now,
    });
  }
}

/**
 * Verify OTP for a phone number.
 * Returns true if valid, throws descriptive error otherwise.
 */
function verifyOTP(phone, otp) {
  const entry = otpStore.get(phone);

  if (!entry) {
    throw new Error('No OTP was sent to this number. Please request a new one.');
  }

  if (Date.now() > entry.expiresAt) {
    otpStore.delete(phone);
    throw new Error('OTP has expired. Please request a new one.');
  }

  // Max 5 wrong attempts
  if (entry.attempts >= 5) {
    otpStore.delete(phone);
    throw new Error('Too many wrong attempts. Please request a new OTP.');
  }

  if (entry.otp !== otp) {
    entry.attempts++;
    throw new Error('Invalid OTP. Please try again.');
  }

  // Valid — consume OTP
  otpStore.delete(phone);
  return true;
}

/**
 * Generate an HMAC-based verification token for a verified phone.
 * Token format: <phone>.<expiresAt>.<signature>
 */
function generateToken(phone) {
  const expiresAt = Date.now() + TOKEN_EXPIRY_MS;
  const payload = `${phone}.${expiresAt}`;
  const signature = crypto
    .createHmac('sha256', OTP_SECRET)
    .update(payload)
    .digest('hex');
  return `${payload}.${signature}`;
}

/**
 * Validate a verification token against a phone number.
 * Returns true if valid and not expired.
 */
function validateToken(token, phone) {
  if (!token) return false;

  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [tokenPhone, expiresAt, signature] = parts;

  if (tokenPhone !== phone) return false;
  if (Date.now() > Number(expiresAt)) return false;

  const expectedSig = crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${tokenPhone}.${expiresAt}`)
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(signature, 'hex'),
    Buffer.from(expectedSig, 'hex')
  );
}

/**
 * Send OTP via Fast2SMS API.
 * Returns the API response data on success, throws on failure.
 */
async function sendSMS(phone, otp) {
  if (!FAST2SMS_KEY) {
    // Dev fallback: log OTP to console instead of sending SMS
    console.log(`\n📱 [DEV] OTP for ${phone}: ${otp}\n`);
    return { dev: true, message: 'OTP logged to console (no API key set)' };
  }

  try {
    const response = await axios.get('https://www.fast2sms.com/dev/bulkV2', {
      params: {
        route: 'q',
        message: `Your Invoicer Pro verification code is: ${otp}. Valid for 5 minutes. Do not share this code.`,
        language: 'english',
        flash: 0,
        numbers: phone,
      },
      headers: {
        'authorization': FAST2SMS_KEY,
        'cache-control': 'no-cache',
      },
    });

    if (response.data && response.data.return === true) {
      console.log(`[OTP] Sent to ${phone}`);
      return response.data;
    } else {
      console.error('[OTP] Fast2SMS error:', response.data);
      throw new Error(response.data?.message || 'Failed to send OTP.');
    }
  } catch (err) {
    if (err.response) {
      console.error('[OTP] Fast2SMS HTTP error:', err.response.status, err.response.data);
      throw new Error('SMS service error. Please try again.');
    }
    throw err;
  }
}

module.exports = { generateOTP, storeOTP, verifyOTP, generateToken, validateToken, sendSMS };
