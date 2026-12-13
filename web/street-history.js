// Keep independent snapshots so live width previews cannot mutate undo history.
export class StreetHistory {
  constructor(elements) {
    this.entries = [structuredClone(elements)];
    this.index = 0;
  }
  get canUndo() {
    return this.index > 0;
  }
  get canRedo() {
    return this.index < this.entries.length - 1;
  }
  commit(elements) {
    if (JSON.stringify(elements) === JSON.stringify(this.entries[this.index])) return;
    this.entries.splice(this.index + 1);
    this.entries.push(structuredClone(elements));
    if (this.entries.length > 100) this.entries.shift();
    this.index = this.entries.length - 1;
  }
  undo() {
    if (this.canUndo) this.index--;
    return structuredClone(this.entries[this.index]);
  }
  redo() {
    if (this.canRedo) this.index++;
    return structuredClone(this.entries[this.index]);
  }
}
