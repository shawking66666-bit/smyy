import test from 'node:test'
import assert from 'node:assert/strict'
import { carouselSlides } from '../src/legacy/prototype/carouselSlides.mjs'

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
