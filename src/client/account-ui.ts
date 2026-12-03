import { changeNickname, logout, requestLoginCode, verifyLoginCode } from './api.ts';
import { byId, initDialog, show } from './dom.ts';
import type { Session } from './session.ts';

/** Sign-in dialog (email, then code) and the signed-in profile (nickname, sign out). */
export function initAccount(session: Session, onAuthChange: () => void): { open: () => void } {
  const dialog = byId('accountDialog', HTMLDialogElement);
  const signedOut = byId('accountSignedOut', HTMLDivElement);
  const signedIn = byId('accountSignedIn', HTMLDivElement);
  const emailForm = byId('emailForm', HTMLFormElement);
  const emailInput = byId('emailInput', HTMLInputElement);
  const codeForm = byId('codeForm', HTMLFormElement);
  const codeInput = byId('codeInput', HTMLInputElement);
  const codeHint = byId('codeHint', HTMLParagraphElement);
  const differentEmail = byId('differentEmailBtn', HTMLButtonElement);
  const accountEmail = byId('accountEmail', HTMLElement);
  const nicknameForm = byId('nicknameForm', HTMLFormElement);
  const nicknameInput = byId('nicknameInput', HTMLInputElement);
  const logoutBtn = byId('logoutBtn', HTMLButtonElement);
  const message = byId('accountMsg', HTMLParagraphElement);
  initDialog(dialog);

  let pendingEmail: string | null = null;

  const say = (text: string, isError = false): void => {
    message.textContent = text;
    message.classList.toggle('error', isError);
  };

  /** Runs an async action with the form's controls disabled and errors shown in the dialog. */
  const submit = (form: HTMLFormElement, action: () => Promise<void>): void => {
    const controls = form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input');
    controls.forEach((c) => (c.disabled = true));
    say('');
    action()
      .catch((err: unknown) => {
        say(err instanceof Error ? err.message : String(err), true);
      })
      .finally(() => {
        controls.forEach((c) => (c.disabled = false));
      });
  };

  const render = (): void => {
    const user = session.user;
    show(signedIn, user !== null);
    show(signedOut, user === null);
    show(emailForm, user === null && pendingEmail === null);
    show(codeForm, user === null && pendingEmail !== null);
    if (user) {
      accountEmail.textContent = user.email;
      nicknameInput.value = user.nickname;
    }
    codeHint.textContent =
      pendingEmail === null ? '' : `We sent a 6-digit code to ${pendingEmail}.`;
  };
  session.onChange(render);

  emailForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = emailInput.value.trim();
    submit(emailForm, async () => {
      await requestLoginCode(email);
      pendingEmail = email;
      codeInput.value = '';
      render();
      codeInput.focus();
    });
  });

  codeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = pendingEmail;
    if (email === null) return;
    submit(codeForm, async () => {
      const user = await verifyLoginCode(email, codeInput.value);
      pendingEmail = null;
      emailInput.value = '';
      session.set(user);
      onAuthChange();
      dialog.close();
    });
  });

  differentEmail.addEventListener('click', () => {
    pendingEmail = null;
    say('');
    render();
    emailInput.focus();
  });

  nicknameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submit(nicknameForm, async () => {
      session.set(await changeNickname(nicknameInput.value));
      onAuthChange();
      say('Nickname saved');
    });
  });

  logoutBtn.addEventListener('click', () => {
    void logout().then(() => {
      session.set(null);
      onAuthChange();
      dialog.close();
    });
  });

  return {
    open: (): void => {
      say('');
      render();
      dialog.showModal();
    },
  };
}
