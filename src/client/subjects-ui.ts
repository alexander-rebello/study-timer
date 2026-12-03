import { byId, el, show } from './dom.ts';
import type { Session } from './session.ts';
import type { SubjectsModel } from './subjects.ts';

/** The "Studying" subject selector on the timer settings screen. */
export function initSubjectSelect(
  session: Session,
  model: SubjectsModel,
  onError: (message: string) => void,
): void {
  const row = byId('subjectRow', HTMLDivElement);
  const select = byId('subjectSelect', HTMLSelectElement);

  const render = (): void => {
    show(row, session.user !== null);
    const options = [
      new Option('No subject', ''),
      ...model.subjects.map((s) => new Option(s.name, String(s.id))),
    ];
    select.replaceChildren(...options);
    select.value = model.activeId === null ? '' : String(model.activeId);
  };
  model.onChange(render);
  session.onChange(render);

  select.addEventListener('change', () => {
    const id = select.value === '' ? null : Number(select.value);
    model.activate(id).catch((err: unknown) => {
      onError(err instanceof Error ? err.message : String(err));
      render();
    });
  });
}

/** Renders the removable subject chips on the account screen. */
export function renderSubjectList(
  list: HTMLElement,
  model: SubjectsModel,
  onRemove: (id: number) => void,
): void {
  list.replaceChildren(
    ...model.subjects.map((subject) => {
      const item = el('li', 'chip chip-group');
      const remove = el('button', 'chip-x', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Delete subject ${subject.name}`);
      remove.addEventListener('click', () => {
        onRemove(subject.id);
      });
      item.append(el('span', 'chip-name', subject.name), remove);
      return item;
    }),
  );
}
