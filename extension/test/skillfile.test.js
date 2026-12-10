const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { read, write } = require('../src/skillfile');

test('skillfile: garde les clés inconnues, gère les blocs YAML et les guillemets', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-s-')), 'x', 'SKILL.md');
  fs.mkdirSync(path.dirname(f));
  fs.writeFileSync(f, '---\nname: x\ndescription: >\n  ligne un\n  ligne deux\nallowed-tools: Read\n---\n# Corps\n');
  assert.equal(read(f).description, 'ligne un ligne deux');
  write(f, { name: 'x', description: 'Dit "oui": parfois', hidden: true, body: '# Nouveau\n' });
  const src = fs.readFileSync(f, 'utf8');
  assert.match(src, /^---\nname: x\ndescription: "Dit \\"oui\\": parfois"\nallowed-tools: Read\ndisable-model-invocation: true\n---\n# Nouveau\n$/);
  const r = read(f);
  assert.equal(r.description, 'Dit "oui": parfois');
  assert.equal(r.hidden, true);
  write(f, { name: 'x', description: 'd', hidden: false, body: 'b' });
  assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /disable-model-invocation/);
  write(path.join(path.dirname(f), '..', 'neuve', 'SKILL.md'), { name: 'neuve', description: 'd', hidden: false, body: 'b' });
  assert.equal(read(path.join(path.dirname(f), '..', 'neuve', 'SKILL.md')).description, 'd');
});
