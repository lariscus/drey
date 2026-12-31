/** A folder a plugin shows files of (`ctx.files.show`). */
export interface ShownFolder {
  /**
   * What the address of every file in it begins with. Append the path below the folder, each segment through
   * `encodeURIComponent` and joined by `/`, and give the result to an `<img>`, `<video>`, `<audio>` or `fetch` of the window
   * side. A video can be sought in. The address is a new one at every call: never store it.
   */
  readonly address: string;
  /** Takes the address back. It also ends with the plugin. */
  end(): void;
}

/** What became of a file that was to go into the recycle bin. */
export type BinAnswer =
  | { readonly binned: true }
  /** It is still there. `reason` is the system's own word for it, such as that the drive has no bin. */
  | { readonly binned: false; readonly reason: string };

/** `ctx.files` (SDK 1.284): files outside the vaults, which the user chose with `ctx.app.pickFile`. For a vault's own use `ctx.vault`. */
export interface PluginFiles {
  /** Lets the window side show the files of `folder` (a full path), subfolders included. */
  show(folder: string): ShownFolder;
  /**
   * Moves one file (a full path) into the recycle bin and never removes it for good: where there is no bin the file stays.
   * Ask the user first.
   */
  moveToBin(file: string): Promise<BinAnswer>;
}
