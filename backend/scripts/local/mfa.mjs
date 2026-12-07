import { totp } from '../../packages/security/index.mjs';
import {readFile} from 'node:fs/promises';
// Explicit local developer tool, never an API or production MFA bypass.
const credentials=JSON.parse(await readFile(new URL('../../private/synthetic-identities.json',import.meta.url),'utf8'));
const principal=credentials.find(p=>p.email===process.argv[2]);if(!principal)throw new Error('Choose a seeded @npay.test email');
console.log(totp(principal.mfaSecretHex));
