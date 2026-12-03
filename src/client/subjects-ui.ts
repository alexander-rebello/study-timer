import { byId, show } from './dom.ts';
import type { Session } from './session.ts';
import type { SubjectsModel } from './subjects.ts';

/** The "Studying" subject selector on the timer settings screen. */
export function initSubjectSelect(
  session: Session,
  model: SubjectsModel,
  onError: (message: string) => void,
): void {
  const row = byId('subjectRow', HTMLElement);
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

/** Lists the subjects in a select, keeping the current choice when it still exists. */
export function renderSubjectOptions(select: HTMLSelectElement, model: SubjectsModel): void {
  const previous = select.value;
  select.replaceChildren(
    ...(model.subjects.length === 0
      ? [new Option('No subjects yet', '')]
      : model.subjects.map((s) => new Option(s.name, String(s.id)))),
  );
  select.disabled = model.subjects.length === 0;
  if ([...select.options].some((o) => o.value === previous)) select.value = previous;
}
