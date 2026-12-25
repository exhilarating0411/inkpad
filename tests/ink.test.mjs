import assert from 'node:assert/strict'
import test from 'node:test'
import { isIPadPen, strokeOptions, strokePath, strokePathExplicit } from '../src/canvas/ink.ts'

const pen = { size: 4, pressure: true, highlighter: false, uniform: true }

test('only iPad pen events opt in, including desktop-mode iPadOS', () => {
  const ipad = { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', maxTouchPoints: 5 }
  const desktop = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', maxTouchPoints: 5 }
  assert.equal(isIPadPen('pen', ipad), true)
  assert.equal(isIPadPen('pen', desktop), true)
  assert.equal(isIPadPen('mouse', ipad), false)
  assert.equal(isIPadPen('touch', ipad), false)
  assert.equal(isIPadPen('pen', { ...desktop, maxTouchPoints: 0 }), false)
  assert.equal(isIPadPen('pen', { userAgent: 'Linux; Android', maxTouchPoints: 10 }), false)
})

test('dense input with alternating pressure and jitter keeps one straight centreline', () => {
  const samples = Array.from({ length: 401 }, (_, i) => [10 + i * 0.25, 20 + (i % 2) * 0.3, i % 2 ? 0.01 : 0.99])
  const flat = samples.flat()
  const path = strokePath(flat, strokeOptions(pen))
  const points = path.slice(1).split('L').map((pair) => pair.split(',').map(Number))
  assert.deepEqual(points[0], [10, 20])
  assert.deepEqual(points.at(-1), [110, 20])
  assert.equal(points.length, samples.length)
  assert.ok(points.slice(1, -1).every(([, y]) => y === 20.15))
  assert.equal(strokePath(flat, strokeOptions(pen, false)), path)
  assert.equal(strokePathExplicit(flat, strokeOptions(pen)), path)
  assert.equal(strokePath(samples.flatMap(([x, y]) => [x, y, 0.5]), strokeOptions(pen)), path)
})

test('pressure corrections, short strokes, dots and sharp turns', () => {
  const opts = strokeOptions(pen)
  const corner = [0, 0, 0, 3, 0, 0.2, 3, 3, 0.9]
  const path = strokePath(corner, opts)
  assert.equal(strokePath([...corner, 3, 0, 0.6, 3, 3, 0.8], opts), path)
  const [x, y] = path.split('L')[1].split(',').map(Number)
  assert.ok(Math.hypot(x - 3, y) < 0.26)
  assert.equal(strokePath([], opts), '')
  assert.match(strokePath([1, 2, 0], opts), /^M1,2[lL]/)
  assert.equal(strokePath([1, 2, 0, 1.1, 2, 1], opts), 'M1,2L1.1,2')
})

test('existing ink, touch, mouse and highlighter paths stay filled outlines', () => {
  const points = [1, 2, 0.2, 3, 4, 0.7, 10, 6, 1]
  for (const opts of [
    { size: 4, pressure: true, highlighter: false },
    { size: 4, pressure: false, highlighter: false },
    { size: 12, pressure: false, highlighter: true },
  ]) {
    assert.match(strokePath(points, strokeOptions(opts)), /Z$/)
    assert.match(strokePathExplicit(points, strokeOptions(opts)), /Z$/)
  }
})
