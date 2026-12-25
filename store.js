// Saves each search as its own file in the "data" folder, so it survives restarts.
import path from "node:path";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function createStore(folder) {
  const fileFor = (id) => path.join(folder, `${id}.json`);

  /** Returns the saved search, or null if there is none with that id. */
  async function load(id) {
    if (!UUID.test(id)) return null; // ids become file names, so accept nothing else
    try {
      return JSON.parse(await readFile(fileFor(id), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }

  return {
    load,
    async save(search) {
      await mkdir(folder, { recursive: true });
      await writeFile(fileFor(search.id), JSON.stringify(search));
    },
    async remove(id) {
      if (UUID.test(id)) await rm(fileFor(id), { force: true });
    },
    /** Newest first. A damaged file is skipped rather than hiding all the others. */
    async list() {
      const names = await readdir(folder).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      const searches = await Promise.all(
        names
          .filter((name) => name.endsWith(".json"))
          .map((name) => load(name.slice(0, -5)).catch(() => null)),
      );
      return searches
        .filter(Boolean)
        .map(({ id, title, updated }) => ({ id, title, updated }))
        .sort((a, b) => b.updated - a.updated);
    },
  };
}
