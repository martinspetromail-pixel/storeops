// Makes a new pair of phone-notification (VAPID) keys for a new station's copy.
// Run once at setup: node setup/new-station/make_vapid_keys.js
// The PUBLIC key goes in STOREOPS_SITES in build/app/index.html. The PRIVATE key goes straight into the new
// project's Edge Function secrets (VAPID_PRIVATE_KEY). Never commit the private key or paste it in chat.
const {generateKeyPairSync} = require('crypto');
const {privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
const jwk = privateKey.export({format: 'jwk'});
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
console.log('VAPID_PUBLIC_KEY=' + pub);
console.log('VAPID_PRIVATE_KEY=' + jwk.d);
