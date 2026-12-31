import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPencilBubblePaths } from '../src/pencilBubble.ts';

test('buildPencilBubblePaths generates distinct overlapping strokes and viewBox matching size', () => {
  const res = buildPencilBubblePaths(260, 120, 180, 'above');
  assert.equal(res.viewBox, '0 0 284 152');
  assert.equal(res.svgWidth, 284);
  assert.equal(res.svgHeight, 152);
  assert.notEqual(res.stroke1Path, res.stroke2Path);
  assert.ok(res.stroke1Path.endsWith('Z'));
  assert.ok(res.stroke2Path.endsWith('Z'));
  assert.ok(res.approxLength > 700);
});

test('buildPencilBubblePaths clamps tail position inside bubble bounds for above and below placements', () => {
  const above = buildPencilBubblePaths(220, 90, 999, 'above');
  const below = buildPencilBubblePaths(220, 90, -50, 'below');
  const side = buildPencilBubblePaths(220, 90, 100, 'kb-side');
  assert.ok(above.fillPath.includes('119.0')); // bottom + 13 = 16+90+13 = 119.0
  assert.ok(below.fillPath.includes('3.0'));   // top - 13 = 16-13 = 3.0
  assert.ok(!side.fillPath.includes('119.0') && !side.fillPath.includes('3.0'));
});

test('buildPencilBubblePaths adapts smoothly when bubble dimensions grow or shrink', () => {
  const small = buildPencilBubblePaths(160, 60, 80, 'above');
  const large = buildPencilBubblePaths(320, 210, 240, 'above');
  assert.ok(large.svgWidth > small.svgWidth);
  assert.ok(large.svgHeight > small.svgHeight);
  assert.ok(large.approxLength > small.approxLength);
});
