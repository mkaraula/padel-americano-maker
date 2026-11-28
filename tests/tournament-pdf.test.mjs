import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTournamentPdf } from '../tournament-pdf.js'
import { generateRotation } from '../tournament.js'

test('the print sheets include every round and leave recorded scores out of the writable tables', () => {
  const players = Array.from({ length: 8 }, (_, index) => ({
    id: String(index), name: 'Player ' + (index + 1), gender: 'man',
  }))
  const settings = { name: 'Club Americano', date: '2026-11-29', start: '18:00', end: '19:30', points: 24 }
  const { rounds } = generateRotation(players, 2, false)
  const tournament = { settings, players, rounds, results: {} }
  const blank = createTournamentPdf(tournament)
  const pages = blank.internal.pages.slice(1).map(page => page.join('\n'))
  const fixtures = pages.slice(0, -1).join('\n')

  assert.ok(pages.length >= 3)
  for (const { number } of rounds) assert.ok(fixtures.includes('(Round ' + number + ') Tj'))
  assert.equal(fixtures.match(/\(1\) Tj/g).length, 7)
  assert.equal(fixtures.match(/\(2\) Tj/g).length, 7)
  assert.match(pages.at(-1), /\(RESULTS\) Tj/)
  for (const { name } of players) assert.ok(pages.at(-1).includes('(' + name + ') Tj'))

  tournament.results[rounds[0].matches[0].id] = 14
  const partlyScored = createTournamentPdf(tournament)
  assert.deepEqual(partlyScored.internal.pages, blank.internal.pages)
  assert.equal(new TextDecoder().decode(blank.output('arraybuffer').slice(0, 5)), '%PDF-')
})
