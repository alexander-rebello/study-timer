import type { Subject } from '../shared/api.ts';
import { createSubject, deleteSubject, fetchSubjects, setActiveSubject } from './api.ts';

/** The signed-in person's subjects and which one new study time is tagged with. */
export class SubjectsModel {
  #subjects: Subject[] = [];
  #activeId: number | null = null;
  readonly #listeners: (() => void)[] = [];

  get subjects(): readonly Subject[] {
    return this.#subjects;
  }

  get activeId(): number | null {
    return this.#activeId;
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  async load(): Promise<void> {
    try {
      const data = await fetchSubjects();
      this.#subjects = data.subjects;
      this.#activeId = data.activeId;
    } catch {
      this.clear();
      return;
    }
    this.#emit();
  }

  clear(): void {
    this.#subjects = [];
    this.#activeId = null;
    this.#emit();
  }

  async add(name: string): Promise<void> {
    await createSubject(name);
    await this.load();
  }

  async remove(id: number): Promise<void> {
    await deleteSubject(id);
    await this.load();
  }

  async activate(id: number | null): Promise<void> {
    await setActiveSubject(id);
    this.#activeId = id;
    this.#emit();
  }

  #emit(): void {
    this.#listeners.forEach((listener) => {
      listener();
    });
  }
}
