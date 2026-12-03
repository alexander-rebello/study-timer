import { deleteAccount, logout, requestLoginCode, updateProfile, verifyLoginCode } from './api.ts';
import { byId, initSegmented, show } from './dom.ts';
import type { Notice } from './notice.ts';
import type { Session } from './session.ts';
import type { SubjectsModel } from './subjects.ts';
import { renderSubjectList } from './subjects-ui.ts';

/** Sign-in (email, then code) and the signed-in profile: nickname, goal, subjects, deletion. */
export function initAccount(
  session: Session,
  subjects: SubjectsModel,
  notice: Notice,
  onAuthChange: () => void,
): void {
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
  const goalForm = byId('goalForm', HTMLFormElement);
  const goalInput = byId('goalInput', HTMLInputElement);
  const subjectList = byId('subjectList', HTMLUListElement);
  const subjectForm = byId('subjectForm', HTMLFormElement);
  const subjectInput = byId('subjectInput', HTMLInputElement);
  const deleteForm = byId('deleteForm', HTMLFormElement);
  const deleteEmail = byId('deleteEmailInput', HTMLInputElement);
  const meTabs = byId('meTabs', HTMLDivElement);
  const panes = document.querySelectorAll<HTMLElement>('[data-me-pane]');

  let pendingEmail: string | null = null;

  const say = (text: string, isError = false): void => {
    if (isError) notice.error(text);
    else if (text === '') notice.error(null);
    else notice.info(text);
  };

  initSegmented(meTabs, 'me', ['profile', 'subjects', 'delete'] as const, (name) => {
    panes.forEach((pane) => {
      show(pane, pane.dataset.mePane === name);
    });
    say('');
  });

  /** Runs an async action with the form's controls disabled and errors shown in the status line. */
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
      goalInput.value = user.dailyGoalMinutes === null ? '' : String(user.dailyGoalMinutes);
    }
    renderSubjectList(subjectList, subjects, (id) => {
      subjects.remove(id).catch((err: unknown) => {
        say(err instanceof Error ? err.message : String(err), true);
      });
    });
    codeHint.textContent =
      pendingEmail === null ? '' : `We sent a 6-digit code to ${pendingEmail}.`;
  };
  session.onChange(render);
  subjects.onChange(render);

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
      session.set(await updateProfile({ nickname: nicknameInput.value }));
      onAuthChange();
      say('Nickname saved');
    });
  });

  goalForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const minutes = goalInput.value.trim() === '' ? null : Number(goalInput.value);
    submit(goalForm, async () => {
      session.set(await updateProfile({ dailyGoalMinutes: minutes }));
      onAuthChange();
      say(minutes === null ? 'Goal removed' : 'Goal saved');
    });
  });

  subjectForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = subjectInput.value;
    submit(subjectForm, async () => {
      await subjects.add(name);
      subjectInput.value = '';
    });
  });

  deleteForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = deleteEmail.value;
    submit(deleteForm, async () => {
      await deleteAccount(email);
      deleteEmail.value = '';
      pendingEmail = null;
      session.set(null);
      subjects.clear();
      onAuthChange();
    });
  });

  logoutBtn.addEventListener('click', () => {
    void logout().then(() => {
      session.set(null);
      subjects.clear();
      onAuthChange();
    });
  });
}
