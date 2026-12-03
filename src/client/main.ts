import { getTheme } from './settings.ts';
import { applyTheme } from './theme.ts';

applyTheme(getTheme(localStorage));

// Two pages share one shell: the timer (personal at "/", shared at any other path) and /profile.
if (location.pathname === '/profile') void import('./profile-page.ts');
else void import('./timer-page.ts');
