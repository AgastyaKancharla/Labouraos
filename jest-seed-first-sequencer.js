// Runs the tests that load the demo seed (prisma/seed.ts) first.
//
// The seed creates fixed records such as BZ-00001 and JS-00001. If another
// test has already made a business or job seeker that took one of those
// codes, the seed fails with "Unique constraint failed on the fields: (code)".
// Every CI part starts on an empty database, so putting the seed tests at the
// front of each part means the seed always meets an empty database. Which part
// a test runs in (sharding) is unchanged.
const fs = require('fs');
const Sequencer = require('@jest/test-sequencer').default;

const usesSeed = new Map();
function loadsSeed(path) {
  if (!usesSeed.has(path)) {
    let text = '';
    try {
      text = fs.readFileSync(path, 'utf8');
    } catch {
      // Unreadable: leave it where the default order puts it.
    }
    usesSeed.set(path, /from ['"][./]*prisma\/seed['"]/.test(text));
  }
  return usesSeed.get(path);
}

class SeedFirstSequencer extends Sequencer {
  sort(tests) {
    const sorted = super.sort(tests);
    const ordered = Array.isArray(sorted) ? sorted : Array.from(sorted);
    return [
      ...ordered.filter((t) => loadsSeed(t.path)),
      ...ordered.filter((t) => !loadsSeed(t.path)),
    ];
  }
}

module.exports = SeedFirstSequencer;
