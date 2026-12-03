import { readLocal } from './preferences.ts';
import { applyAppearance } from './theme.ts';

applyAppearance(readLocal(localStorage));

// Two pages share one shell: the timer (personal at "/", shared at any other path) and /profile.
if (location.pathname === '/profile') void import('./profile-page.ts');
else void import('./timer-page.ts');
