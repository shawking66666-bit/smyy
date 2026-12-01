import test from 'node:test'
import assert from 'node:assert/strict'
import { CAROUSEL_PINNED_MAX, carouselItems, carouselSlides } from '../src/legacy/prototype/carouselSlides.mjs'

test('does not duplicate cards when all cases fit in the carousel', () => {
  assert.deepEqual(carouselSlides(['p3'], 3), ['p3'])
  assert.deepEqual(carouselSlides(['p1', 'p2', 'p3'], 3), ['p1', 'p2', 'p3'])
})

test('adds wraparound clones only when the carousel can move', () => {
  assert.deepEqual(
    carouselSlides(['p1', 'p2', 'p3', 'p4'], 3),
    ['p2', 'p3', 'p4', 'p1', 'p2', 'p3', 'p4', 'p1', 'p2', 'p3'],
  )
})

test('caps pinned carousel items and falls back to the first five', () => {
  const pinned = Array.from({ length: CAROUSEL_PINNED_MAX + 8 }, (_, index) => ({ id: `p${index}`, pinned: true }))
  assert.equal(carouselItems(pinned).length, CAROUSEL_PINNED_MAX)
  assert.equal(carouselItems(pinned).at(-1).id, `p${CAROUSEL_PINNED_MAX - 1}`)

  const plain = Array.from({ length: 9 }, (_, index) => ({ id: `p${index}` }))
  assert.deepEqual(carouselItems(plain).map(item => item.id), ['p0', 'p1', 'p2', 'p3', 'p4'])
})
