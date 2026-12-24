import {chmodSync, lstatSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

// Fixed server-owned paths only. SQLite creates sidecars with the database mode.
// Tighten any pre-existing files too, without changing their contents or owner.
function restrict(file) {
  const stat = lstatSync(file,{throwIfNoEntry:false});
  if (!stat) return;
  if (!stat.isFile()) throw Error('invalid_store_path');
  if (stat.mode & 0o077) chmodSync(file,0o600);
}

export function privateStore(path) {
  const disk = path !== ':memory:';
  if (disk) {
    for (const suffix of ['','-wal','-shm','-journal']) restrict(path+suffix);
  }
  const db = new DatabaseSync(path,{allowExtension:false});
  try {
    if (disk) restrict(path);
    db.exec('PRAGMA trusted_schema=OFF');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
