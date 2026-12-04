/**
 * security.js – password hashing (scrypt) and session-token helpers.
 * Uses only Node's built-in crypto module.
 */
const crypto = require('crypto');

const SCRYPT_KEYLEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function isHashed(value) {
  return typeof value === 'string' && value.startsWith('scrypt$');
}

function verifyPassword(password, stored) {
  if (!isHashed(stored)) return false;
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(String(password), salt, expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** Password policy: at least 8 chars with a letter and a digit. */
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw))  return 'Password must contain at least one letter and one number.';
  return null;
}

module.exports = { hashPassword, verifyPassword, isHashed, newToken, hashToken, passwordProblem };
