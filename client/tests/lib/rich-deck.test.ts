import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteSlide, duplicateSlide, isRichDeckPath, parseRichDeck, reorderSlides, replaceSlideHtml } from '@/lib/rich-deck.ts';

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
