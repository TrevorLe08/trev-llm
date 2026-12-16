import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeMoveSnap, computeResize, deleteSlide, duplicateSlide, isRichDeckPath, parseRichDeck, reorderSlides, replaceSlideHtml } from '@/lib/rich-deck.ts';

const SAMPLE = `<!doctype html>
<html>
<head>
<style>
  .slide { width: 1280px; height: 720px; }
  /* <section class="slide"></section> inside style */
</style>
</head>
<body>
<!-- <section class="slide" data-title="Commented"></section> -->
<section class="slide" data-title="Cover &amp; Intro">
  <h1>Welcome</h1>
  <section class="nested"><p>Inner section</p></section>
  <aside class="notes">Open strong</aside>
</section>
<section class="slide" data-slide>
  <h2>Key <em>Points</em></h2>
  <ul><li>Fast</li><li>Safe</li></ul>
</section>
<section class="hero-card slide">
  <h3>Next Steps</h3>
  <aside class="notes">Line 1<br>Line 2</aside>
</section>
<script>
  const dummy = '<section class="slide">Fake</section>';
</script>
</body>
</html>`;

test('isRichDeckPath matches .deck.html case-insensitively only', () => {
  assert.equal(isRichDeckPath('slides/demo.deck.html'), true);
  assert.equal(isRichDeckPath('DEMO.DECK.HTML'), true);
  assert.equal(isRichDeckPath('dash/app.html'), false);
  assert.equal(isRichDeckPath('slides/demo.pptx'), false);
});

test('parseRichDeck handles nested sections, ignores comments/scripts/styles, and extracts titles & notes', () => {
  const slides = parseRichDeck(SAMPLE);
  assert.equal(slides.length, 3);
  assert.equal(slides[0].title, 'Cover & Intro');
  assert.equal(slides[0].notes, 'Open strong');
  assert.ok(slides[0].outerHtml.includes('Inner section'));

  assert.equal(slides[1].title, 'Key Points');
  assert.equal(slides[1].notes, '');

  assert.equal(slides[2].title, 'Next Steps');
  assert.equal(slides[2].notes, 'Line 1\nLine 2');
});

test('replaceSlideHtml, reorderSlides, duplicateSlide, and deleteSlide preserve surrounding markup', () => {
  const replaced = replaceSlideHtml(SAMPLE, 1, '<section class="slide" data-title="Updated"><h2>Updated</h2></section>');
  const afterReplace = parseRichDeck(replaced);
  assert.equal(afterReplace.length, 3);
  assert.equal(afterReplace[1].title, 'Updated');
  assert.ok(replaced.includes('<style>'));
  assert.ok(replaced.includes("const dummy = '<section class=\"slide\">Fake</section>';"));

  const moved = reorderSlides(SAMPLE, 2, 0);
  assert.deepEqual(
    parseRichDeck(moved).map((s) => s.title),
    ['Next Steps', 'Cover & Intro', 'Key Points'],
  );

  const duped = duplicateSlide(SAMPLE, 0);
  assert.deepEqual(
    parseRichDeck(duped).map((s) => s.title),
    ['Cover & Intro', 'Cover & Intro', 'Key Points', 'Next Steps'],
  );

  const deleted = deleteSlide(SAMPLE, 1);
  assert.deepEqual(
    parseRichDeck(deleted).map((s) => s.title),
    ['Cover & Intro', 'Next Steps'],
  );

  // deleting the last remaining slide is a no-op
  const single = deleteSlide(deleteSlide(SAMPLE, 1), 1);
  assert.equal(parseRichDeck(single).length, 1);
  assert.equal(deleteSlide(single, 0), single);
});

test('computeMoveSnap aligns to slide center and sibling edges within tolerance', () => {
  const targets = [{ left: 100, top: 200, w: 300, h: 100 }];
  // Moving left edge close to target left (104 vs 100) and top close to target top (203 vs 200)
  const nearSibling = computeMoveSnap({ left: 104, top: 203, w: 200, h: 80 }, targets);
  assert.equal(nearSibling.dx, -4);
  assert.equal(nearSibling.dy, -3);
  assert.ok(nearSibling.guides.some((g) => g.axis === 'x' && g.pos === 100));
  assert.ok(nearSibling.guides.some((g) => g.axis === 'y' && g.pos === 200));

  // Center of 200px box at left=543 => centerX=643 -> snaps -3 to slide center 640
  const nearCenter = computeMoveSnap({ left: 543, top: 10, w: 200, h: 80 }, []);
  assert.equal(nearCenter.dx, -3);
  assert.ok(nearCenter.guides.some((g) => g.axis === 'x' && g.pos === 640));

  // Outside tolerance (all anchors > 6px away from targets and slide guides) does not snap
  const far = computeMoveSnap({ left: 112, top: 230, w: 200, h: 80 }, targets);
  assert.deepEqual(far, { dx: 0, dy: 0, guides: [] });
});

test('computeResize handles corners, opposite anchor edges, minSize clamp, Shift aspect lock, and snap', () => {
  const start = { left: 100, top: 100, w: 200, h: 100 };

  const se = computeResize(start, 'se', 50, -20);
  assert.deepEqual(se.box, { left: 100, top: 100, w: 250, h: 80 });

  // Pulling NW shifts top-left while keeping bottom-right fixed at (300, 200)
  const nw = computeResize(start, 'nw', 20, 10);
  assert.deepEqual(nw.box, { left: 120, top: 110, w: 180, h: 90 });

  // Pulling past minimum size clamps cleanly to 24px
  const clamped = computeResize(start, 'w', 500, 0);
  assert.deepEqual(clamped.box, { left: 276, top: 100, w: 24, h: 100 });

  // Shift locks initial 2:1 aspect ratio
  const locked = computeResize(start, 'se', 100, 0, { lockAspect: true });
  assert.deepEqual(locked.box, { left: 100, top: 100, w: 300, h: 150 });

  // Snap east edge to sibling right edge (400)
  const snapped = computeResize(start, 'e', 97, 0, { targets: [{ left: 300, top: 50, w: 100, h: 40 }], snap: true });
  assert.deepEqual(snapped.box, { left: 100, top: 100, w: 300, h: 100 });
  assert.ok(snapped.guides.some((g) => g.axis === 'x' && g.pos === 400));
});
