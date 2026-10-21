// Forgot the app password? Stop nothing, just run: pnpm --dir server reset-lock
// It removes the password; the app opens without one until you set a new one in Settings → Privacy.
import { setPassword } from './core/auth.ts';

setPassword(null);
console.log('App lock removed. Reload the app.');
