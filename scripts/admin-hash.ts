/**
 * Genera l'hash scrypt della password dell'amministratore da mettere in ADMIN_PASSWORD_HASH.
 * Uso: npm run admin:hash -- "una-password-di-almeno-12-caratteri"
 */
import { hashPassword } from '../src/server/security/crypto';

const password = process.argv[2];
if (!password) {
  console.error('Uso: npm run admin:hash -- "password"');
  process.exit(1);
}
console.log(await hashPassword(password));
