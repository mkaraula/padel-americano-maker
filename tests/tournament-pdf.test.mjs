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
  assert.match(fixtures, /\(MARCOCANO\) Tj/)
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

test('German print sheets translate the fixtures and results and format the booking date', () => {
  const players = Array.from({ length: 4 }, (_, index) => ({
    id: String(index), name: 'Player ' + (index + 1), gender: 'man',
  }))
  const settings = { name: 'Club Americano', date: '2026-11-29', start: '18:00', end: '19:30', points: 24 }
  const { rounds } = generateRotation(players, 1, false)
  const doc = createTournamentPdf({ settings, players, rounds, results: {} }, 'de')
  const pages = doc.internal.pages.slice(1).map(page => page.join('\n'))
  const fixtures = pages.slice(0, -1).join('\n')

  assert.match(fixtures, /\(SPIELPLAN\) Tj/)
  assert.match(fixtures, /29\.11\.2026.*4 Personen.*24 Punkte pro Spiel/)
  for (const { number } of rounds) assert.ok(fixtures.includes('(Runde ' + number + ') Tj'))
  assert.match(pages.at(-1), /\(ERGEBNISSE\) Tj/)
  assert.match(pages.at(-1), /\(Remis\) Tj/)
})

test('timed print sheets show the exact start times and allow independent team scores', () => {
  const players = Array.from({ length: 4 }, (_, index) => ({ id: String(index), name: 'Player ' + index }))
  const settings = {
    name: 'Timed Americano', date: '2026-11-29', start: '18:00', end: '18:40',
    drawMode: 'timed', matchMinutes: '10', breakDuration: '90', breakUnit: 'seconds',
  }
  const { rounds } = generateRotation(players, 1, false)
  const doc = createTournamentPdf({ settings, players, rounds, results: {} })
  const fixtures = doc.internal.pages[1].join('\n')
  assert.match(fixtures, /10 minutes per match/)
  assert.match(fixtures, /\(18:11:30\) Tj/)
  assert.match(fixtures, /Write both team scores/)
})
