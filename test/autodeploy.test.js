const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { brokenPython, touchesDetoxify } = require('../autodeploy.js');

function findPython() {
  for (const name of ['python3', 'python']) {
    try {
      execFileSync(name, ['--version'], { stdio: 'ignore' });
      return name;
    } catch {
    }
  }
  return null;
}

const python = findPython();

test('only changes under detoxify/ restart the moderation api', () => {
  assert.equal(touchesDetoxify('index.js\nmoderation.js'), false);
  assert.equal(touchesDetoxify('index.js\ndetoxify/main.py'), true);
  assert.equal(touchesDetoxify('detoxify/requirements.txt'), true);
  assert.equal(touchesDetoxify('notdetoxify/main.py'), false);
});

test('brokenPython finds a python file that does not parse', { skip: !python && 'no python on this machine' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khoibot-deploy-'));
  try {
    fs.mkdirSync(path.join(dir, 'detoxify'));
    fs.writeFileSync(path.join(dir, 'detoxify', 'good.py'), 'def ok():\n    return 1\n');
    fs.writeFileSync(path.join(dir, 'detoxify', 'bad.py'), 'def broken(:\n    return 1\n');

    assert.equal(await brokenPython('detoxify/good.py\nindex.js', dir, python), null);

    const broken = await brokenPython('detoxify/good.py\ndetoxify/bad.py', dir, python);
    assert.equal(broken.file, 'detoxify/bad.py');
    assert.match(broken.message, /SyntaxError/);

    assert.equal(fs.existsSync(path.join(dir, 'detoxify', '__pycache__')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('brokenPython skips files that were deleted in the pull', { skip: !python && 'no python on this machine' }, async () => {
  assert.equal(await brokenPython('detoxify/gone.py', os.tmpdir(), python), null);
});
