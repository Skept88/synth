/** Something the interface can watch: `version` changes whenever its contents do. */
export class Observable {
  version = 0;
  #listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  protected changed() {
    this.version++;
    for (const listener of this.#listeners) listener();
  }
}
