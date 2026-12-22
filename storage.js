export const TOURNAMENT_PREFIX = 'aricano:v1:tournament:'
const DRAW_DEFAULTS = { drawMode: 'rotation', matchMinutes: '10', breakDuration: '90', breakUnit: 'seconds' }

export function newId() {
  return crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export function createDraft(now = new Date()) {
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-')
  return {
    version: 1,
    id: newId(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    status: 'draft',
    settings: {
      name: '', date, courts: '2', start: '18:00', end: '19:30', points: '', manualPoints: false, restrictTeammates: false,
      ...DRAW_DEFAULTS,
    },
    players: [],
    rounds: [],
    results: {},
  }
}

export function tournamentStore(storage) {
  function read(key) {
    const raw = storage.getItem(key)
    if (!raw) return null
    try {
      const tournament = JSON.parse(raw)
      if (tournament.version === 1 && key === TOURNAMENT_PREFIX + tournament.id) {
        tournament.settings = { ...DRAW_DEFAULTS, ...tournament.settings }
        for (const player of tournament.players) {
          if (player.gender !== 'woman') player.gender = 'man'
        }
        return tournament
      }
    } catch {
      // A malformed entry cannot be opened. Other tournaments remain available.
    }
    return null
  }

  return {
    list() {
      const tournaments = []
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        if (!key?.startsWith(TOURNAMENT_PREFIX)) continue
        const tournament = read(key)
        if (tournament) tournaments.push(tournament)
      }
      return tournaments.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },
    load(id) {
      return read(TOURNAMENT_PREFIX + id)
    },
    save(tournament) {
      const updated = { ...tournament, updatedAt: new Date().toISOString() }
      storage.setItem(TOURNAMENT_PREFIX + tournament.id, JSON.stringify(updated))
      return updated
    },
    remove(id) {
      storage.removeItem(TOURNAMENT_PREFIX + id)
    },
  }
}
