export const POINT_OPTIONS = [12, 16, 20, 24, 32]
export const RALLY_SECONDS = 30
export const BREAK_SECONDS = 90

export function playerLabels(players, unnamedPlayer = 'Unnamed player') {
  const totals = new Map()
  const counts = new Map()
  for (const { name } of players) totals.set(name.trim(), (totals.get(name.trim()) ?? 0) + 1)
  return new Map(players.map(({ id, name }) => {
    const label = name.trim() || unnamedPlayer
    const number = (counts.get(label) ?? 0) + 1
    counts.set(label, number)
    return [id, totals.get(label) > 1 ? label + ' (' + number + ')' : label]
  }))
}

export function bookingTime(settings) {
  function toSeconds(time) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN
    const [hours, minutes] = time.split(':').map(Number)
    return hours * 3600 + minutes * 60
  }

  const start = toSeconds(settings.start)
  const end = toSeconds(settings.end)
  return end > start ? { start, end, duration: end - start } : null
}

export function timedDurations(settings) {
  const minutes = wholeNumber(settings.matchMinutes)
  const pause = wholeNumber(settings.breakDuration, 0)
  if (minutes === null || pause === null) return null
  const matchSeconds = minutes * 60
  const breakSeconds = pause * (settings.breakUnit === 'minutes' ? 60 : 1)
  return Number.isSafeInteger(matchSeconds + breakSeconds)
    ? { matchSeconds, breakSeconds } : null
}

export function roundTiming(booking, points, index, timing) {
  const { matchSeconds, breakSeconds } = timing ?? { matchSeconds: points * RALLY_SECONDS, breakSeconds: BREAK_SECONDS }
  const start = booking.start + index * (matchSeconds + breakSeconds)
  return { start, overrun: start + matchSeconds > booking.end }
}

export function formatClock(seconds, daySuffix = 'd', exact = false) {
  const minutes = exact ? Math.floor(seconds / 60) : Math.round(seconds / 60)
  const days = Math.floor(minutes / 1440)
  const hoursLabel = String(Math.floor(minutes / 60) % 24).padStart(2, '0')
  const minutesLabel = String(minutes % 60).padStart(2, '0')
  const secondsLabel = exact && seconds % 60 ? ':' + String(seconds % 60).padStart(2, '0') : ''
  return hoursLabel + ':' + minutesLabel + secondsLabel + (days ? ' (+' + days + daySuffix + ')' : '')
}

export function pointsSuggestion(rounds, duration) {
  const options = POINT_OPTIONS.map(points => {
    const match = points * RALLY_SECONDS
    const total = rounds * match + (rounds - 1) * BREAK_SECONDS
    const fit = Math.min(rounds, Math.floor((duration + BREAK_SECONDS) / (match + BREAK_SECONDS)))
    return { points, total, fit }
  })
  return { options, recommended: options.findLast(option => option.total <= duration)?.points ?? null }
}

export function wholeNumber(value, minimum = 1) {
  if (!/^\d+$/.test(String(value))) return null
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= minimum ? number : null
}

export function assessRoster(players, restrictTeammates) {
  const women = players.map(player => restrictTeammates && player.gender === 'woman')
  const nonWomen = women.filter(isWoman => !isWoman).length
  const pairs = []
  const unavailable = []
  for (let first = 0; first < players.length; first++) {
    for (let second = first + 1; second < players.length; second++) {
      if (women[first] && women[second]) continue
      const partner = { first, second, id: pairs.length }
      if (players.length < 4 || nonWomen - Number(!women[first]) - Number(!women[second]) < 1) {
        unavailable.push([players[first].id, players[second].id])
      } else {
        pairs.push(partner)
      }
    }
  }
  const capacity = Math.min(Math.floor(players.length / 4), Math.floor(nonWomen / 2))
  return { pairs, unavailable, capacity, women, unrestricted: women.filter(Boolean).length <= 1 }
}

function drawHistory(size, previousRounds, indices) {
  const appearances = Array(size).fill(0)
  const lastPlayed = Array(size).fill(-1)
  const opponents = Array.from({ length: size }, () => Array(size).fill(0))

  function record(first, second, round) {
    for (const player of [...first, ...second]) {
      appearances[player]++
      lastPlayed[player] = round
    }
    for (const player of first) {
      for (const opponent of second) {
        opponents[player][opponent]++
        opponents[opponent][player]++
      }
    }
  }

  previousRounds.forEach((round, index) => {
    for (const match of round.matches) {
      record(match.teams[0].map(id => indices.get(id)), match.teams[1].map(id => indices.get(id)), index)
    }
  })
  return { appearances, lastPlayed, opponents, record }
}

function opponentCost(first, second, opponents) {
  return opponents[first.first][second.first] + opponents[first.first][second.second]
    + opponents[first.second][second.first] + opponents[first.second][second.second]
}

function disjoint(a, b) {
  return a.first !== b.first && a.first !== b.second && a.second !== b.first && a.second !== b.second
}

function endgameCost(pairs, covered) {
  const unpaired = pairs.filter(team => !covered[team.id])
  const bits = new Map(unpaired.map((team, index) => [team.id, 1 << index]))
  const compatible = unpaired.map(team => unpaired.reduce((mask, other) =>
    disjoint(team, other) ? mask | bits.get(other.id) : mask, 0))
  const full = (1 << unpaired.length) - 1
  const memo = new Map([[0, 0]])

  // A team that cannot be matched with another uncovered team costs one repeated partnership.
  function cost(mask) {
    if (memo.has(mask)) return memo.get(mask)
    const first = mask & -mask
    const rest = mask ^ first
    let best = 1 + cost(rest)
    for (let options = rest & compatible[31 - Math.clz32(first)]; options && best; options &= options - 1) {
      best = Math.min(best, cost(rest ^ (options & -options)))
    }
    memo.set(mask, best)
    return best
  }

  return (first, second) => {
    const next = full & ~((bits.get(first.id) ?? 0) | (bits.get(second.id) ?? 0))
    return covered[first.id] + covered[second.id] + cost(next)
  }
}

function partnerWaves(size, offset, pairs) {
  const byPlayers = new Map(pairs.map(pair => [pair.first * size + pair.second, pair]))
  const slots = Array.from({ length: size }, (_, index) => (index + offset) % size)
  if (size % 2) slots.push(-1)
  const waves = []
  for (let wave = 0; wave < slots.length - 1; wave++) {
    const teams = []
    for (let index = 0; index < slots.length / 2; index++) {
      const a = slots[index]
      const b = slots[slots.length - 1 - index]
      if (a >= 0 && b >= 0) teams.push(byPlayers.get(Math.min(a, b) * size + Math.max(a, b)))
    }
    waves.push(teams)
    slots.splice(1, 0, slots.pop())
  }
  return waves
}

function circleDraw(size, pairs, courts, previousRounds, history) {
  const waves = partnerWaves(size, previousRounds.length % size, pairs)
  const rounds = []
  while (waves.length) {
    // With an odd roster, give the bye to a player who has played more and rested least recently.
    if (size % 2) waves.sort((a, b) => wavePriority(b) - wavePriority(a))
    const teams = waves.shift()
    while (teams.length) {
      const round = []
      const splitWave = teams.length > courts * 2
      if (splitWave) teams.sort((a, b) => lastAppearance(a) - lastAppearance(b))
      while (teams.length && round.length < courts) {
        const first = teams.shift()
        let best = 0
        for (let next = 1; next < teams.length; next++) {
          const candidate = teams[next]
          const incumbent = teams[best]
          const wait = splitWave ? lastAppearance(candidate) - lastAppearance(incumbent) : 0
          if (wait < 0 || (wait === 0
            && opponentCost(first, candidate, history.opponents) < opponentCost(first, incumbent, history.opponents))) {
            best = next
          }
        }
        const [second] = teams.splice(best, 1)
        history.record([first.first, first.second], [second.first, second.second], previousRounds.length + rounds.length)
        round.push([first, second])
      }
      rounds.push(round)
    }
  }
  return rounds

  function lastAppearance(team) {
    return history.lastPlayed[team.first] + history.lastPlayed[team.second]
  }

  function wavePriority(teams) {
    const playing = new Set(teams.flatMap(team => [team.first, team.second]))
    const bye = history.appearances.findIndex((_, index) => !playing.has(index))
    if (bye < 0) return 0
    return history.appearances[bye] * (size + previousRounds.length + 1) + history.lastPlayed[bye]
  }
}

function evenRoundCount(size, slots) {
  let divisor = size
  while (slots) [divisor, slots] = [slots, divisor % slots]
  return size / divisor
}

function balanceTargets(appearances, { women, womenCount }, courts) {
  const totalAfterRound = appearances.reduce((total, played) => total + played, 4 * courts)
  const average = totalAfterRound / appearances.length
  const minimum = Math.floor(average)
  const maximum = Math.ceil(average)
  const womenAlreadyPlayed = appearances.reduce((total, played, player) => total + (women[player] ? played : 0), 0)
  const proportionalSpots = Math.round(average * womenCount) - womenAlreadyPlayed
  const minSpots = Math.max(0, 4 * courts - (appearances.length - womenCount))
  const maxSpots = Math.min(womenCount, 2 * courts)
  return {
    women: Math.max(minSpots, Math.min(maxSpots, proportionalSpots)),
    priority: appearances.map(played => Number(played < minimum) - Number(played >= maximum)),
  }
}

function greedyDraw(size, pairs, courts, previousRounds, history, attempt, balance) {
  const covered = new Uint8Array(pairs.length)
  let remaining = pairs.length
  const rounds = []
  let repeats = 0
  let gaps = 0
  let earlyImbalance = 0
  let unusedEarlyCourts = 0
  let consecutiveRests = 0
  let opponentRepeats = 0

  while (remaining) {
    const roundNumber = previousRounds.length + rounds.length
    const occupied = new Uint8Array(size)
    const round = []
    const maximum = Math.max(...history.appearances)
    const priority = history.appearances.map((played, player) =>
      (maximum - played) * 8 + Math.min(7, roundNumber - history.lastPlayed[player] - 1) * 3)
    const earlyRound = balance && rounds.length < balance.roundCount
    const targets = earlyRound && attempt > 0 ? balanceTargets(history.appearances, balance, courts) : null
    let womenInRound = 0

    while (round.length < courts && remaining) {
      const available = pairs.filter(team => !occupied[team.first] && !occupied[team.second])
      const repeatsAfter = remaining <= 14 ? endgameCost(pairs, covered) : () => 0
      const spotsLeftForWomen = 2 * (courts - round.length - 1)
      let best
      let fewestRepeats = Infinity
      let bestScore = -Infinity
      for (const first of available) {
        if (covered[first.id] && !targets) continue
        for (const second of available) {
          if (((targets || !covered[second.id]) && first.id >= second.id) || !disjoint(first, second)) continue
          const projectedRepeats = repeatsAfter(first, second)
          if (projectedRepeats > fewestRepeats) continue
          const { first: a, second: b } = first
          const { first: c, second: d } = second
          const repeatedTeams = covered[first.id] + covered[second.id]
          let balanceScore = 0
          if (targets) {
            const needed = targets.priority[a] + targets.priority[b] + targets.priority[c] + targets.priority[d]
            // Some attempts allow a repeat-only match if it helps close an early attendance gap.
            if (repeatedTeams === 2 && (attempt % 2 === 1 || needed <= 0)) continue
            const womenSelected = womenInRound + Number(balance.women[a]) + Number(balance.women[b])
              + Number(balance.women[c]) + Number(balance.women[d])
            const groupGap = Math.max(0, womenSelected - targets.women, targets.women - womenSelected - spotsLeftForWomen)
            balanceScore = needed * 100 - groupGap * 120
          }
          const attendance = priority[a] + priority[b] + priority[c] + priority[d]
          const variety = opponentCost(first, second, history.opponents)
          const tie = ((Math.imul(first.id + 1, 2747636419) ^ Math.imul(second.id + 1, 2654435761 + attempt * 701))
            >>> 0) / 4294967296
          const score = balanceScore + attendance * (attempt % 3 + 1) - repeatedTeams * (14 + attempt * 3)
            - Math.min(variety, 20) * 0.25 + tie * (attempt ? 1.5 : 0.1)
          if (projectedRepeats < fewestRepeats || score > bestScore) {
            fewestRepeats = projectedRepeats
            bestScore = score
            best = [first, second]
          }
        }
      }
      if (!best) break
      opponentRepeats += opponentCost(...best, history.opponents)
      history.record(...best.map(team => [team.first, team.second]), roundNumber)
      for (const team of best) {
        occupied[team.first] = occupied[team.second] = 1
        if (!covered[team.id]) remaining--
        else repeats++
        covered[team.id] = 1
        if (targets) womenInRound += Number(balance.women[team.first]) + Number(balance.women[team.second])
      }
      round.push(best)
    }
    if (earlyRound) {
      if (remaining) unusedEarlyCourts += courts - round.length
      const average = history.appearances.reduce((sum, played) => sum + played, 0) / size
      const minimum = Math.floor(average)
      const maximum = Math.ceil(average)
      earlyImbalance += history.appearances.reduce((sum, played) =>
        sum + Math.max(0, minimum - played, played - maximum), 0)
    }
    gaps += Math.max(0, Math.max(...history.appearances) - Math.min(...history.appearances) - 1)
    if (roundNumber > 0) consecutiveRests += history.lastPlayed.filter(last => last < roundNumber - 1).length
    rounds.push(round)
  }
  return { rounds, quality: [unusedEarlyCourts, earlyImbalance, repeats, gaps, consecutiveRests, rounds.length, opponentRepeats] }
}

function betterDraw(candidate, best) {
  for (let index = 0; index < candidate.quality.length; index++) {
    if (candidate.quality[index] !== best.quality[index]) return candidate.quality[index] < best.quality[index]
  }
  return false
}

export function generateRotation(players, courtCount, restrictTeammates, previousRounds = []) {
  const { pairs, capacity, unrestricted, unavailable, women } = assessRoster(players, restrictTeammates)
  const courts = Math.min(wholeNumber(courtCount) ?? 0, capacity)
  if (!courts) return { rounds: [], unavailable, partnershipCount: pairs.length }

  const size = players.length
  const indices = new Map(players.map((player, index) => [player.id, index]))
  const getHistory = () => drawHistory(size, previousRounds, indices)
  const canUseWaves = unrestricted && (
    (size % 4 === 0 && capacity % courts === 0) || (size % 4 === 1 && courts === capacity)
  )

  let draw
  if (canUseWaves) {
    draw = circleDraw(size, pairs, courts, previousRounds, getHistory())
  } else {
    const womenCount = women.filter(Boolean).length
    // For restricted multi-court draws, try to balance the first point where equal play is possible.
    const balance = !unrestricted && courts > 1 && womenCount * 2 <= size
      ? { women, womenCount, roundCount: evenRoundCount(size, 4 * courts) }
      : null
    let best = greedyDraw(size, pairs, courts, previousRounds, getHistory(), 0, balance)
    const attempts = size <= 12 || (balance && size <= 18) ? 12 : balance && size <= 24 ? 4 : 1
    for (let attempt = 1; attempt < attempts; attempt++) {
      const candidate = greedyDraw(size, pairs, courts, previousRounds, getHistory(), attempt, balance)
      if (betterDraw(candidate, best)) best = candidate
    }
    draw = best.rounds
  }

  const rounds = fixtureRounds(players, draw, previousRounds)
  return { rounds, unavailable, partnershipCount: pairs.length }
}

function fixtureRounds(players, draw, previousRounds = []) {
  const rotation = (previousRounds.at(-1)?.rotation ?? 0) + 1
  return draw.map((matches, index) => {
    const number = previousRounds.length + index + 1
    return {
      number,
      rotation,
      matches: matches.map((teams, court) => ({
        id: number + '-' + (court + 1),
        court: court + 1,
        teams: teams.map(team => [players[team.first].id, players[team.second].id]),
      })),
    }
  })
}

export function timedDrawPlan(roster, courtCount, booking, { matchSeconds, breakSeconds }) {
  const size = roster.women.length
  const courts = Math.min(courtCount, roster.capacity)
  const womenCount = roster.women.filter(Boolean).length
  if (!courts || womenCount * 2 > size) return null

  const availableRounds = matchSeconds > booking.duration ? 0
    : 1 + Math.floor((booking.duration - matchSeconds) / (matchSeconds + breakSeconds))
  const slotsPerRound = courts * 4
  // With identical match counts, total appearances must be divisible by four.
  const step = size % 2 ? 4 : size % 4 ? 2 : 1
  const maxPerPlayer = Math.min(availableRounds, Math.floor(availableRounds * slotsPerRound / size))
  const matchesPerPlayer = Math.floor(maxPerPlayer / step) * step
  const totalSlots = matchesPerPlayer * size
  const roundCount = Math.ceil(totalSlots / slotsPerRound)
  const minimumRounds = Math.ceil(step * size / slotsPerRound)
  const finish = roundCount ? booking.start + (roundCount - 1) * (matchSeconds + breakSeconds) + matchSeconds : null
  return { slotsPerRound, totalSlots, matchesPerPlayer, roundCount, minimumRounds, availableRounds, finish }
}

export function generateTimedDraw(players, roster, plan) {
  const size = players.length
  const indices = players.map((_, index) => index)
  const women = indices.filter(index => roster.women[index])
  const others = indices.filter(index => !roster.women[index])
  const history = drawHistory(size, [])
  const partners = Array.from({ length: size }, () => Array(size).fill(0))
  const draw = []

  for (let start = 0; start < plan.totalSlots; start += plan.slotsPerRound) {
    const slots = Math.min(plan.slotsPerRound, plan.totalSlots - start)
    // Distribute women's spots evenly across each pass through the roster. Every round has
    // at least as many other spots, and the complete schedule uses each group's exact quota.
    const womenSlots = Math.floor((start + slots) * women.length / size) - Math.floor(start * women.length / size)
    const overlap = Array(size).fill(0)
    const selectedWomen = select(women, womenSlots)
    const selectedOthers = select(others, slots - womenSlots)
    const teams = []
    while (selectedWomen.length || selectedOthers.length) {
      const first = selectedWomen.length ? selectedWomen.shift() : selectedOthers.shift()
      selectedOthers.sort((a, b) => partners[first][a] - partners[first][b])
      const second = selectedOthers.shift()
      partners[first][second]++
      partners[second][first]++
      teams.push({ first, second })
    }

    const matches = []
    while (teams.length) {
      const first = teams.shift()
      teams.sort((a, b) => opponentCost(first, a, history.opponents) - opponentCost(first, b, history.opponents))
      const second = teams.shift()
      history.record([first.first, first.second], [second.first, second.second], draw.length)
      matches.push([first, second])
    }
    draw.push(matches)

    function select(pool, count) {
      if (!count) return []
      const available = pool.slice()
      const selected = []
      while (selected.length < count) {
        available.sort((a, b) => history.appearances[a] - history.appearances[b]
          || overlap[a] - overlap[b] || history.lastPlayed[a] - history.lastPlayed[b])
        const player = available.shift()
        selected.push(player)
        for (const candidate of indices) {
          overlap[candidate] += partners[player][candidate] + history.opponents[player][candidate]
        }
      }
      return selected
    }
  }
  return fixtureRounds(players, draw)
}

export function matchScore(tournament, matchId) {
  const saved = tournament.results[matchId]
  if (saved === undefined) return null
  return tournament.settings.drawMode === 'timed' ? saved : [saved, Number(tournament.settings.points) - saved]
}

export function getStandings(tournament, order = 'points') {
  const statistics = new Map(tournament.players.map(player => [player.id, {
    ...player, points: 0, played: 0, wins: 0, draws: 0, losses: 0,
  }]))
  for (const round of tournament.rounds) {
    for (const match of round.matches) {
      const score = matchScore(tournament, match.id)
      if (!score) continue
      const [a, b] = score
      for (const [team, score, other] of [[match.teams[0], a, b], [match.teams[1], b, a]]) {
        for (const id of team) {
          const player = statistics.get(id)
          player.points += score
          player.played++
          if (score > other) player.wins++
          else if (score < other) player.losses++
          else player.draws++
        }
      }
    }
  }

  const metric = order === 'average' ? 'average' : 'points'
  const value = player => player[metric] ?? -1
  const sorted = [...statistics.values()].map(player => ({
    ...player, average: player.played ? player.points / player.played : null,
  })).sort((a, b) => value(b) - value(a) || a.name.localeCompare(b.name))
  let rank = 1
  return sorted.map((player, index) => {
    if (index && value(player) !== value(sorted[index - 1])) rank = index + 1
    return { ...player, rank: player[metric] === null ? null : rank }
  })
}

export function firstUnscoredRound(tournament) {
  const index = tournament.rounds.findIndex(round => round.matches.some(match => tournament.results[match.id] === undefined))
  return index === -1 ? Math.max(0, tournament.rounds.length - 1) : index
}

export function resultProgress(tournament) {
  return {
    played: Object.keys(tournament.results).length,
    total: tournament.rounds.reduce((count, round) => count + round.matches.length, 0),
  }
}

export function restingPlayers(players, round) {
  const assigned = new Set(round.matches.flatMap(match => match.teams.flat()))
  return players.filter(player => !assigned.has(player.id))
}
