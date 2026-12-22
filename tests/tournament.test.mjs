import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assessRoster, bookingTime, firstUnscoredRound, formatClock, generateRotation, generateTimedDraw, getStandings,
  pointsSuggestion, restingPlayers, resultProgress, roundTiming, timedDrawPlan, timedDurations, wholeNumber,
} from '../tournament.js'
import { createDraft, TOURNAMENT_PREFIX, tournamentStore } from '../storage.js'

const roster = (size, women = 0) => Array.from({ length: size }, (_, index) => ({
  id: String(index + 1), name: 'Player ' + (index + 1), gender: index < women ? 'woman' : 'man',
}))
const partnerships = rounds => rounds.flatMap(round => round.matches.flatMap(match =>
  match.teams.map(team => team.slice().sort().join(':'))))

test('four players cover all six partnerships once in three matches', () => {
  const players = roster(4)
  const { rounds } = generateRotation(players, 1, false)
  assert.equal(rounds.length, 3)
  assert.equal(new Set(partnerships(rounds)).size, 6)
  assert.deepEqual(generateRotation(players, 9, false).rounds, rounds)
})

test('timed draws use the maximum equal match count within court and booking limits', () => {
  const players = roster(8)
  const assessment = assessRoster(players, false)
  const booking = bookingTime({ start: '18:00', end: '18:56' })
  const timing = timedDurations({ matchMinutes: '10', breakDuration: '90', breakUnit: 'seconds' })

  const oneCourt = timedDrawPlan(assessment, 1, booking, timing)
  assert.equal(oneCourt.availableRounds, 5)
  assert.equal(oneCourt.roundCount, 4)
  assert.equal(oneCourt.matchesPerPlayer, 2)
  const assigned = generateTimedDraw(players, assessment, oneCourt).flatMap(round =>
    round.matches.flatMap(match => match.teams.flat()))
  for (const { id } of players) assert.equal(assigned.filter(player => player === id).length, 2)

  const twoCourts = timedDrawPlan(assessment, 2, booking, timing)
  assert.equal(twoCourts.matchesPerPlayer, 5)
  assert.equal(twoCourts.finish, booking.end)
  assert.equal(roundTiming(booking, null, 4, timing).overrun, false)
  assert.equal(formatClock(roundTiming(booking, null, 1, timing).start, 'd', true), '18:11:30')
  assert.deepEqual(timedDurations({ matchMinutes: '10', breakDuration: '2', breakUnit: 'minutes' }),
    { matchSeconds: 600, breakSeconds: 120 })
  assert.equal(timedDurations({ matchMinutes: '10', breakDuration: '', breakUnit: 'seconds' }), null)
})

test('timed draws preserve teammate restrictions and report when equal play is impossible', () => {
  const players = roster(9, 4)
  const assessment = assessRoster(players, true)
  const timing = { matchSeconds: 600, breakSeconds: 0 }
  const short = timedDrawPlan(assessment, 2, { start: 0, duration: 2400 }, timing)
  assert.equal(short.matchesPerPlayer, 0)
  assert.equal(short.minimumRounds, 5)
  const plan = timedDrawPlan(assessment, 2, { start: 0, duration: 3000 }, timing)
  assert.equal(plan.matchesPerPlayer, 4)
  const counts = new Map(players.map(({ id }) => [id, 0]))
  for (const { matches } of generateTimedDraw(players, assessment, plan)) {
    const assigned = new Set()
    assert.ok(matches.length <= 2)
    for (const { teams } of matches) {
      for (const team of teams) {
        assert.ok(team.some(id => players.find(player => player.id === id).gender === 'man'))
        for (const id of team) {
          assert.ok(!assigned.has(id))
          assigned.add(id)
          counts.set(id, counts.get(id) + 1)
        }
      }
    }
    assert.ok(Math.max(...counts.values()) - Math.min(...counts.values()) <= 1)
  }
  assert.deepEqual([...counts.values()], Array(players.length).fill(4))
  assert.equal(timedDrawPlan(assessRoster(roster(9, 5), true), 2, { start: 0, duration: 3600 }, timing), null)
})

test('timed standings use both recorded scores, including zero and draws', () => {
  const players = roster(4)
  const assessment = assessRoster(players, false)
  const plan = timedDrawPlan(assessment, 1, { start: 0, duration: 1200 }, { matchSeconds: 600, breakSeconds: 0 })
  const rounds = generateTimedDraw(players, assessment, plan)
  const [first, second] = rounds.map(round => round.matches[0])
  const tournament = { players, settings: { drawMode: 'timed' }, rounds, results: { [first.id]: [0, 7] } }
  for (const row of getStandings(tournament)) {
    const won = first.teams[1].includes(row.id)
    assert.deepEqual([row.played, row.points, row.wins, row.losses], won ? [1, 7, 1, 0] : [1, 0, 0, 1])
  }
  tournament.results[second.id] = [3, 3]
  for (const row of getStandings(tournament)) assert.deepEqual([row.played, row.draws], [2, 1])
})

test('eight players on two courts cover all 28 partnerships once over seven rounds', () => {
  const players = roster(8)
  const { rounds } = generateRotation(players, 2, false)
  assert.equal(rounds.length, 7)
  assert.equal(partnerships(rounds).length, 28)
  assert.equal(new Set(partnerships(rounds)).size, 28)
  for (const round of rounds) {
    assert.deepEqual(round.matches.map(match => match.court), [1, 2])
    assert.equal(new Set(round.matches.flatMap(match => match.teams.flat())).size, 8)
    assert.deepEqual(restingPlayers(players, round), [])
  }
})

test('five players have one new rest each round and stay within one appearance', () => {
  const players = roster(5)
  const { rounds } = generateRotation(players, 1, false)
  const played = new Map(players.map(player => [player.id, 0]))
  let lastBye
  for (const round of rounds) {
    const resting = restingPlayers(players, round)
    assert.equal(resting.length, 1)
    assert.notEqual(resting[0].id, lastBye)
    lastBye = resting[0].id
    for (const id of round.matches[0].teams.flat()) played.set(id, played.get(id) + 1)
    assert.ok(Math.max(...played.values()) - Math.min(...played.values()) <= 1)
  }
  assert.equal(rounds.length, 5)
  assert.equal(new Set(partnerships(rounds)).size, 10)
  const next = generateRotation(players, 1, false, rounds).rounds
  assert.equal(next[0].number, 6)
  assert.equal(next[0].rotation, 2)
  assert.notEqual(restingPlayers(players, next[0])[0].id, lastBye)
  assert.equal(new Set(partnerships(next)).size, 10)
})

test('the restriction forbids women teaming up and explains unfieldable partnerships', () => {
  const tooFew = roster(4, 3)
  assert.equal(generateRotation(tooFew, 1, true).rounds.length, 0)
  assert.equal(generateRotation(tooFew, 1, false).rounds.length, 3)

  const players = roster(5, 3)
  const { rounds, unavailable } = generateRotation(players, 2, true)
  assert.deepEqual(unavailable, [['4', '5']])
  assert.deepEqual([...new Set(partnerships(rounds))].sort(), ['1:4', '1:5', '2:4', '2:5', '3:4', '3:5'])
  for (const { matches } of rounds) assert.equal(matches.length, 1)

  const split = generateRotation(roster(6, 3), 1, true)
  assert.equal(split.rounds.length, 6)
  assert.equal(new Set(partnerships(split.rounds)).size, 12)
})

test('all legal partnerships are covered across court capacities and restricted rosters', () => {
  for (let size = 4; size <= 11; size++) {
    for (const women of [0, 2, size - 2]) {
      for (const courts of [1, 2, 3]) {
        const players = roster(size, women)
        const expected = assessRoster(players, true)
        const { rounds } = generateRotation(players, courts, true)
        assert.equal(new Set(partnerships(rounds)).size, expected.pairs.length)
        for (const round of rounds) {
          assert.ok(round.matches.length <= courts)
          const assigned = round.matches.flatMap(match => match.teams.flat())
          assert.equal(new Set(assigned).size, assigned.length)
        }
      }
    }
  }
})

test('a 15-player draw on two courts gives everyone eight matches by round 15 when the roster permits it', () => {
  const booking = bookingTime({ start: '18:00', end: '21:00' })
  const points = 20
  assert.equal(roundTiming(booking, points, 14).overrun, false)
  assert.equal(roundTiming(booking, points, 15).overrun, true)

  for (const women of [0, 2, 4, 5, 6, 7]) {
    const players = roster(15, women)
    const restricted = women > 0
    const { rounds, partnershipCount } = generateRotation(players, 2, restricted)
    const counts = new Map(players.map(({ id }) => [id, 0]))
    const matchResults = {}
    assert.equal(new Set(partnerships(rounds)).size, partnershipCount)
    for (const round of rounds.slice(0, 15)) {
      assert.equal(round.matches.length, 2)
      const assigned = round.matches.flatMap(match => match.teams.flat())
      assert.equal(new Set(assigned).size, 8)
      for (const match of round.matches) {
        for (const team of match.teams) {
          assert.ok(team.some(id => players[Number(id) - 1].gender === 'man'))
        }
        matchResults[match.id] = 10
      }
      for (const player of assigned) counts.set(player, counts.get(player) + 1)
      assert.ok(Math.max(...counts.values()) - Math.min(...counts.values()) <= 1)
    }

    const standings = getStandings({ players, settings: { points }, rounds, results: matchResults })
    assert.equal(Object.keys(matchResults).length, 30)
    assert.ok(standings.every(player => player.played === 8))
  }
})

test('booking suggestions account for parallel matches, exact fits and short bookings', () => {
  const players = roster(8)
  const full = generateRotation(players, 2, false).rounds.length
  const fewerCourts = generateRotation(players, 1, false).rounds.length
  const extraCourt = generateRotation(players, 3, false).rounds.length
  const booking = bookingTime({ start: '18:00', end: '19:33' })
  assert.equal(pointsSuggestion(full, booking.duration).recommended, 24)
  assert.equal(pointsSuggestion(full, booking.duration - 1).recommended, 20)
  assert.equal(pointsSuggestion(fewerCourts, 120 * 60).recommended, 12)
  assert.equal(pointsSuggestion(full, 120 * 60).recommended, 24)
  assert.deepEqual(pointsSuggestion(extraCourt, booking.duration), pointsSuggestion(full, booking.duration))
  const short = pointsSuggestion(full, 5 * 60)
  assert.equal(short.recommended, null)
  assert.deepEqual(short.options.map(option => option.fit), [0, 0, 0, 0, 0])
  assert.equal(pointsSuggestion(1, 360).recommended, 12)
  assert.equal(pointsSuggestion(1, 359).recommended, null)
  assert.equal(roundTiming(booking, 24, 6).overrun, false)
  assert.equal(roundTiming(booking, 24, 7).overrun, true)
  assert.equal(formatClock(roundTiming(booking, 24, 1).start), '18:14')
  assert.equal(formatClock(roundTiming(booking, 24, 2).start), '18:27')
  assert.equal(formatClock(roundTiming(booking, 20, 1).start), '18:12')
  assert.equal(bookingTime({ start: '19:00', end: '18:00' }), null)
  assert.equal(bookingTime({ start: '18:00', end: '18:00' }), null)
})

test('saved scores, corrections, ties and a shutout update all standings columns', () => {
  const players = roster(8)
  players[0].name = players[1].name
  const { rounds } = generateRotation(players, 2, false)
  const tournament = { players, settings: { points: 24 }, rounds, results: {} }
  const [first, second] = rounds[0].matches
  tournament.results[first.id] = 14
  assert.equal(firstUnscoredRound(tournament), 0)

  const firstStandings = getStandings(tournament)
  for (const [teamIndex, team] of first.teams.entries()) {
    for (const id of team) {
      const { points, played, wins, draws, losses, rank } = firstStandings.find(player => player.id === id)
      assert.deepEqual([points, played, wins, draws, losses, rank], teamIndex ? [10, 1, 0, 0, 1, 3] : [14, 1, 1, 0, 0, 1])
    }
  }

  tournament.results[first.id] = 12
  const corrected = getStandings(JSON.parse(JSON.stringify(tournament)))
  for (const player of corrected) {
    const played = first.teams.flat().includes(player.id) ? 1 : 0
    assert.deepEqual([player.points, player.played, player.wins, player.draws, player.losses], [12 * played, played, 0, played, 0])
  }
  assert.deepEqual(resultProgress(tournament), { played: 1, total: 14 })

  tournament.results[second.id] = 0
  const shutout = getStandings(tournament).find(player => player.id === second.teams[0][0])
  assert.deepEqual([shutout.points, shutout.played, shutout.losses], [0, 1, 1])
  assert.equal(firstUnscoredRound(tournament), 1)
  assert.equal(wholeNumber('0', 0), 0)
  for (const invalid of ['', '-1', '1.5', '1e1', ' 1']) assert.equal(wholeNumber(invalid, 0), null)
})

test('standings default to total points and can rank by average across scored matches', () => {
  const tournament = {
    players: roster(9),
    settings: { points: 24 },
    rounds: [
      { matches: [{ id: '1-1', teams: [['1', '2'], ['3', '4']] }] },
      { matches: [{ id: '2-1', teams: [['1', '2'], ['5', '6']] }] },
      { matches: [{ id: '3-1', teams: [['3', '4'], ['7', '8']] }] },
      { matches: [{ id: '4-1', teams: [['5', '9'], ['1', '3']] }] },
    ],
    results: { '1-1': 10, '2-1': 10, '3-1': 24 },
  }

  assert.deepEqual(getStandings(tournament).map(player => player.id), ['3', '4', '1', '2', '5', '6', '7', '8', '9'])
  const byAverage = getStandings(tournament, 'average')
  assert.deepEqual(byAverage.map(player => player.id), ['3', '4', '5', '6', '1', '2', '7', '8', '9'])
  assert.deepEqual(byAverage.map(player => player.average), [19, 19, 14, 14, 10, 10, 0, 0, null])
  assert.deepEqual(byAverage.map(player => player.rank), [1, 1, 3, 3, 5, 5, 7, 7, null])

  tournament.results['1-1'] = 11
  const updated = getStandings(tournament, 'average').find(player => player.id === '1')
  assert.deepEqual([updated.average, updated.played], [10.5, 2])
})

test('versioned tournament entries survive reopening and deletion stays isolated', () => {
  const records = new Map()
  const storage = {
    get length() { return records.size },
    key: index => [...records.keys()][index],
    getItem: key => records.get(key),
    setItem: (key, value) => records.set(key, value),
    removeItem: key => records.delete(key),
  }
  const first = createDraft()
  const second = createDraft()
  first.settings.name = 'First tournament'
  second.settings.name = 'Second tournament'
  second.settings.points = '17'
  second.settings.manualPoints = true
  for (const field of ['drawMode', 'matchMinutes', 'breakDuration', 'breakUnit']) delete second.settings[field]
  second.players = [{ id: '1', gender: '' }, { id: '2', gender: 'other' }, { id: '3', gender: 'woman' }]
  const store = tournamentStore(storage)
  store.save(first)
  store.save(second)
  records.set('other-app-data', 'keep')
  assert.equal(store.list().length, 2)
  assert.ok(records.has(TOURNAMENT_PREFIX + second.id))
  const reloaded = tournamentStore(storage)
  reloaded.remove(first.id)
  assert.equal(reloaded.load(first.id), null)
  assert.equal(reloaded.load(second.id).settings.points, '17')
  assert.equal(reloaded.load(second.id).settings.drawMode, 'rotation')
  assert.deepEqual(reloaded.load(second.id).players.map(player => player.gender), ['man', 'man', 'woman'])
  assert.equal(records.get('other-app-data'), 'keep')
})
