import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { registerStaffSocket, activityHistoryRoom } from './socketAuth.js';

const socketFor = (user) => {
  const rooms = new Set();
  return { rooms, data: { user }, join: (room) => rooms.add(room), on: () => {} };
};

test('only the approved history reader joins the activity history room', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'activity-readers-'));
  const file = path.join(directory, 'readers.json');
  const reader = 'a'.repeat(24);
  await writeFile(file, JSON.stringify({ version: 1, readerIds: [reader] }));
  await chmod(file, 0o600);
  const previous = process.env.MATTER_ACTIVITY_READERS_FILE;
  process.env.MATTER_ACTIVITY_READERS_FILE = file;
  t.after(async () => {
    if (previous === undefined) delete process.env.MATTER_ACTIVITY_READERS_FILE;
    else process.env.MATTER_ACTIVITY_READERS_FILE = previous;
    await rm(directory, { recursive: true, force: true });
  });
  const approved = socketFor({ _id: reader, role: 'admin', isActive: true });
  const other = socketFor({ _id: 'b'.repeat(24), role: 'admin', isActive: true });
  const inactive = socketFor({ _id: reader, role: 'admin', isActive: false });
  registerStaffSocket(approved);
  registerStaffSocket(other);
  registerStaffSocket(inactive);
  assert.equal(approved.rooms.has(activityHistoryRoom), true);
  assert.equal(other.rooms.has(activityHistoryRoom), false);
  assert.equal(inactive.rooms.has(activityHistoryRoom), false);
});
