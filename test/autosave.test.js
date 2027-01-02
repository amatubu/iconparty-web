import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Autosave } from '../src/autosave.js';

/** 控えの置き場所の代わり。した事を log に残す */
function setUp({ fails = false, ...options } = {}) {
  const log = [];
  const picture = { state: null, busy: false };
  const act = (name) => async () => {
    log.push(name);
    if (fails) throw new Error('いっぱい');
  };
  const autosave = new Autosave({
    store: { write: act('write'), remove: act('remove') },
    getState: () => picture.state,
    getDraft: () => ({}),
    isBusy: () => picture.busy,
    onFail: () => log.push('fail'),
    ...options,
  });
  return { autosave, picture, log };
}

test('変わったときだけ控えを書き、要らなくなったら消す', async () => {
  const { autosave, picture, log } = setUp();
  await autosave.flush();
  assert.deepEqual(log, []);
  const revision = {};
  picture.state = { revision, unsaved: true };
  await autosave.flush();
  picture.state = { revision, unsaved: true };
  await autosave.flush();
  assert.deepEqual(log, ['write']);
  picture.state = { revision, unsaved: false };
  await autosave.flush();
  picture.state = null;
  await autosave.flush();
  assert.deepEqual(log, ['write', 'write', 'remove']);
});

test('書けなかったら知らせて、次にもう一度試す', async () => {
  const { autosave, picture, log } = setUp({ fails: true });
  picture.state = { revision: {}, unsaved: true };
  await autosave.flush();
  await autosave.flush();
  assert.deepEqual(log, ['write', 'fail', 'write', 'fail']);
});

test('描いている途中は待ち、描き終えてから書く', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { autosave, picture, log } = setUp();
  picture.state = { revision: {}, unsaved: true };
  picture.busy = true;
  autosave.schedule();
  t.mock.timers.tick(1000);
  assert.deepEqual(log, []);
  picture.busy = false;
  t.mock.timers.tick(1000);
  assert.deepEqual(log, ['write']);
});
