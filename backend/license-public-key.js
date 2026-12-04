/**
 * The PUBLIC half of the voucher-signing key (made by `npm run vendor:keygen`).
 * It can only CHECK vouchers, never create them, so it is safe to ship and to commit.
 * Do not edit: installers built with a different key reject your vouchers.
 */
module.exports = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA3fZ0UjppDJXq+0Nf/xmPRT7aMC1T5MBN7BqcYSAeHkI=
-----END PUBLIC KEY-----
`;
