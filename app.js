import {
  assessRoster, bookingTime, BREAK_SECONDS, firstUnscoredRound, formatClock, generateRotation,
  getStandings, playerLabels, pointsSuggestion, RALLY_SECONDS, restingPlayers, resultProgress, roundTiming, wholeNumber,
} from './tournament.js'
import { createDraft, newId, TOURNAMENT_PREFIX, tournamentStore } from './storage.js'
import { mountInstallPrompt } from './install.js'

const main = document.querySelector('main')
const toast = document.querySelector('#toast')
const dialog = document.querySelector('#confirmation')
const genderOptions = [['man', 'Male'], ['woman', 'Female']]
const dayFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const averageFormatter = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const statusLabels = { draft: 'Draft', active: 'In progress', finished: 'Finished' }
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character])
const plural = (count, noun) => count + ' ' + noun + (count === 1 ? '' : 's')
const routeTo = (id, page) => '#/tournament/' + encodeURIComponent(id) + '/' + page
const nameOf = tournament => tournament.settings.name.trim() || 'Untitled tournament'
const displayDate = value => dayFormatter.format(new Date(value.length === 10 ? value + 'T12:00:00' : value))

let store
let page = 'library'
let tournament
let roundIndex = 0
let standingsOrder = 'points'
let editingMatch = null
let cachedDraw
let toastTimer

function button(label, action, style = 'secondary', attributes = '') {
  return '<button type="button" class="button ' + style + '" data-action="' + action + '" ' + attributes + '>' + label + '</button>'
}

function notify(message, error = false) {
  clearTimeout(toastTimer)
  toast.textContent = message
  toast.classList.toggle('error', error)
  if (!error) toastTimer = setTimeout(() => { toast.textContent = '' }, 2800)
}

function clearNotice() {
  clearTimeout(toastTimer)
  toast.textContent = ''
}

function showLibrary() {
  const entries = store.list()
  main.innerHTML = `
    <section class="hero" aria-labelledby="library-title">
      <div class="hero-content">
        <p class="eyebrow">Padel Americano</p>
        <h1 id="library-title">Your next<br>Americano.</h1>
        <p>Plan your rotation, score every court, and see who comes out on top.</p>
        ${button('<span aria-hidden="true">+</span> New tournament', 'create', 'primary')}
      </div>
    </section>
    <section class="library" aria-labelledby="saved-title">
      <div class="section-heading">
        <h2 id="saved-title">Saved tournaments</h2>
        <span class="count">${entries.length}</span>
      </div>
      ${entries.length ? '<ul class="tournament-list">' + entries.map(renderEntry).join('') + '</ul>' : `
        <div class="empty-state">
          <span class="court-icon" aria-hidden="true"></span>
          <h3>No tournaments yet</h3>
          <p>Create a tournament to get your first draw going.</p>
        </div>`}
    </section>
    <footer class="local-note"><span class="device-icon" aria-hidden="true"></span>
      <p>Tournaments are stored in this browser on this device. Clearing site data removes them.</p>
    </footer>`
  mountInstallPrompt(main.querySelector(entries.length ? '.local-note' : '.library'))
}

function renderEntry(entry) {
  const destination = { draft: 'setup', active: 'fixtures', finished: 'standings' }[entry.status]
  const name = escape(nameOf(entry))
  const entryId = 'data-id="' + escape(entry.id) + '"'
  return `<li class="tournament-entry">
    <div class="entry-icon" aria-hidden="true"><span class="court-icon"></span></div>
    <div class="entry-details">
      <h3><a href="${routeTo(entry.id, destination)}">${name}</a></h3>
      <p><time>${escape(displayDate(entry.settings.date || entry.createdAt))}</time> · ${plural(entry.players.length, 'player')}</p>
    </div>
    <span class="status ${entry.status}">${statusLabels[entry.status]}</span>
    <div class="entry-actions">
      <a class="button secondary" href="${routeTo(entry.id, destination)}" aria-label="Open ${name}">Open</a>
      ${entry.players.length ? button('Copy players', 'copy-players', 'secondary', entryId + ' aria-label="Copy players from ' + name + '"') : ''}
      ${button('Delete', 'delete', 'plain danger', entryId + ' aria-label="Delete ' + name + '"')}
    </div>
  </li>`
}

function tournamentHeading(current, title) {
  return `<div class="workspace-heading">
    <p class="eyebrow"><a href="#/">Tournaments</a><span aria-hidden="true">/</span><span class="workspace-name">${escape(tournament.settings.name.trim() || 'New tournament')}</span></p>
    <div class="title-row"><h1>${title}</h1><span class="status ${tournament.status}">${statusLabels[tournament.status]}</span></div>
    ${tournament.status === 'draft' ? '' : `<div class="workspace-navigation">
      <nav class="tabs" aria-label="Tournament">
        ${['Fixtures', 'Standings'].map(label => {
          const key = label.toLowerCase()
          return `<a href="${routeTo(tournament.id, key)}"${current === key ? ' aria-current="page"' : ''}>${label}</a>`
        }).join('')}
      </nav>
      ${button('Export PDF', 'export-pdf')}
    </div>`}
  </div>`
}

function renderPlayer(player, index) {
  const name = escape(player.name)
  return `<li class="player-row" data-player="${escape(player.id)}">
    <input class="player-name" aria-label="Player ${index + 1} name" data-player-field="name" value="${name}" placeholder="Player name" autocomplete="off">
    <select aria-label="Gender for player ${index + 1}" data-player-field="gender">
      ${genderOptions.map(([value, label]) => `<option value="${value}"${player.gender === value ? ' selected' : ''}>${label}</option>`).join('')}
    </select>
    ${button('<span aria-hidden="true">×</span>', 'remove-player', 'icon', 'aria-label="Remove player ' + (index + 1) + '"')}
  </li>`
}

function showSetup() {
  const settings = tournament.settings
  main.innerHTML = tournamentHeading('setup', 'Tournament setup') + `
    <div class="setup-grid">
      <section class="panel">
        <h2>Tournament details</h2>
        <div class="fields">
          <label>Tournament name<input id="tournament-name" data-setting="name" value="${escape(settings.name)}" placeholder="Friday Americano" autocomplete="off"></label>
          <div class="field-pair">
            <label>Booking date<input type="date" data-setting="date" value="${escape(settings.date)}"></label>
            <label>Courts<input type="number" inputmode="numeric" min="1" step="1" data-setting="courts" value="${escape(settings.courts)}"></label>
          </div>
          <div class="field-pair">
            <label>Booking start<input type="time" data-setting="start" value="${escape(settings.start)}"></label>
            <label>Booking end<input type="time" data-setting="end" value="${escape(settings.end)}"></label>
          </div>
          <label class="check-row">
            <input type="checkbox" data-setting="restrictTeammates" ${settings.restrictTeammates ? 'checked' : ''}>
            <span><strong>Restrict teammates</strong><small>Two women can oppose each other, but can’t be on the same team.</small></span>
          </label>
        </div>
      </section>
      <section class="panel">
        <div class="section-heading"><h2>Players</h2><span class="count">${tournament.players.length}</span></div>
        ${tournament.players.length ? `<ul class="player-list">${tournament.players.map(renderPlayer).join('')}</ul>`
          : '<p class="muted roster-empty">Add at least four players to make a draw.</p>'}
        <form class="add-player" id="add-player">
          <input name="player" aria-label="New player name" placeholder="Player name" autocomplete="off" required>
          <button class="button secondary">Add player</button>
        </form>
        <div id="roster-feedback"></div>
      </section>
      <section class="panel booking-panel">
        <h2>Points per match</h2>
        <div id="booking-feedback"></div>
        <div class="points-control">
          <label>Match total<input id="match-points" data-setting="points" type="number" inputmode="numeric" min="1" step="1" placeholder="Choose points"></label>
          ${button('Use suggestion', 'auto-points', 'plain', 'id="auto-points"')}
        </div>
      </section>
    </div>
    <div class="page-actions">
      <p id="setup-error" role="alert"></p>
      ${button('Generate fixtures', 'generate', 'primary')}
    </div>`
  updateSetupFeedback()
}

function setupAnalysis() {
  const { players, settings } = tournament
  const courts = wholeNumber(settings.courts)
  const booking = bookingTime(settings)
  const roster = assessRoster(players, settings.restrictTeammates)
  const key = JSON.stringify([players.map(({ id, gender }) => [id, gender]), courts, settings.restrictTeammates])
  let draw
  if (courts && roster.capacity) {
    if (cachedDraw?.key !== key) cachedDraw = { key, draw: generateRotation(players, courts, settings.restrictTeammates) }
    draw = cachedDraw.draw
  }
  const suggestion = draw && booking ? pointsSuggestion(draw.rounds.length, booking.duration) : null
  return { courts, booking, roster, draw, suggestion }
}

function updateSetupFeedback() {
  const { booking, roster, draw, suggestion } = setupAnalysis()
  const rosterFeedback = main.querySelector('#roster-feedback')
  if (tournament.players.length >= 4 && !roster.capacity) {
    rosterFeedback.innerHTML = '<p class="hint warning">With this restriction, a legal match requires at least two male players.</p>'
  } else if (roster.capacity && roster.unavailable.length) {
    const names = playerLabels(tournament.players)
    rosterFeedback.innerHTML = `<details class="hint"><summary>${plural(roster.unavailable.length, 'partnership')} cannot be fielded</summary>
      <p>Each of these teams would leave only women for the opposing team.</p>
      <ul>${roster.unavailable.map(pair => '<li>' + pair.map(id => escape(names.get(id))).join(' + ') + '</li>').join('')}</ul>
    </details>`
  } else {
    rosterFeedback.textContent = ''
  }

  const feedback = main.querySelector('#booking-feedback')
  const pace = `Estimate based on ${RALLY_SECONDS} seconds per rally and ${BREAK_SECONDS} seconds between rounds.`
  if (suggestion) {
    feedback.innerHTML = `<p class="recommendation${suggestion.recommended ? '' : ' warning'}">
      ${suggestion.recommended
        ? '<strong>' + suggestion.recommended + ' points suggested</strong> · ' + plural(draw.rounds.length, 'round') + ' fit the booking'
        : '<strong>The full draw exceeds the booking</strong> · ' + plural(draw.rounds.length, 'round') + ' in the draw'}
      </p>
      <ul class="point-options" aria-label="Rounds that fit by point total">
        ${suggestion.options.map(({ points, fit }) => `<li>
          ${button('<strong>' + points + ' pts</strong><small>' + plural(fit, 'round') + ' fit</small>',
            'pick-points', 'point-option', 'data-points="' + points + '"')}
        </li>`).join('')}
      </ul><p class="hint">${pace}</p>`
  } else {
    feedback.innerHTML = `<p class="hint">${booking
      ? 'Add a playable roster and court count to see a suggestion.'
      : 'Enter a booking end time later than the start time on the same day.'}</p><p class="hint">${pace}</p>`
  }
  const input = main.querySelector('#match-points')
  const points = tournament.settings.manualPoints ? tournament.settings.points : suggestion?.recommended ?? ''
  if (input.value !== String(points)) input.value = points
  main.querySelector('#auto-points').hidden = !tournament.settings.manualPoints
}

function progressBar(played, total) {
  return `<div class="progress-strip"><progress value="${played}" max="${total}" aria-label="Results saved"></progress>
    <span>${played} / ${total} results saved</span></div>`
}

function showFixtures() {
  const current = tournament.rounds[roundIndex]
  const names = playerLabels(tournament.players)
  const onBreak = restingPlayers(tournament.players, current)
  const { played, total } = resultProgress(tournament)
  const { start, overrun } = roundTiming(bookingTime(tournament.settings), Number(tournament.settings.points), roundIndex)
  const active = tournament.status === 'active'
  const lastRound = roundIndex === tournament.rounds.length - 1
  main.innerHTML = tournamentHeading('fixtures', 'Fixtures') + `
    ${progressBar(played, total)}
    <section aria-labelledby="round-title">
      <div class="round-heading">
        <div>
          <p class="eyebrow">Rotation ${current.rotation} · ${tournament.settings.points} points per match</p>
          <h2 id="round-title" tabindex="-1">Round ${current.number} <span>· ${formatClock(start)}</span></h2>
        </div>
        ${overrun ? '<span class="status overrun">Past booking end</span>' : ''}
      </div>
      <div class="matches">${current.matches.map(match => renderMatch(match, names, active)).join('')}</div>
      <aside class="break-panel">
        <h3>On break</h3>
        ${onBreak.length ? '<ul>' + onBreak.map(player => '<li>' + escape(names.get(player.id)) + '</li>').join('') + '</ul>'
          : '<p>Everyone is playing</p>'}
      </aside>
      <nav class="round-nav" aria-label="Rounds">
        ${button('Previous round', 'previous', 'secondary', roundIndex === 0 ? 'disabled' : '')}
        <span>${current.number} / ${tournament.rounds.length}</span>
        ${button('Next round', 'next', 'secondary', lastRound ? 'disabled' : '')}
      </nav>
    </section>
    ${active ? `<div class="page-actions fixture-actions">
      ${button('Finish tournament', 'finish', 'secondary')}
      ${played === total ? button('Start another rotation', 'continue', 'primary') : ''}
    </div>` : ''}`
}

function renderMatch(match, names, active) {
  const [a, b] = match.teams
  const score = tournament.results[match.id]
  const points = Number(tournament.settings.points)
  const saved = score !== undefined
  const scoreStyle = saved ? ' class="score-value"' : ''
  const editing = editingMatch === match.id && active
  const team = ids => ids.map(id => '<span>' + escape(names.get(id)) + '</span>').join('')
  return `<article class="match panel" aria-labelledby="court-${match.id}">
    <div class="court-heading">
      <h3 id="court-${match.id}">Court ${match.court}</h3>
      <span class="status ${saved ? 'saved' : 'unplayed'}">${saved ? 'Saved' : 'Unplayed'}</span>
    </div>
    <div class="scoreboard">
      <div class="team"><span class="team-tag">Team A</span>${team(a)}<strong${scoreStyle}>${saved ? score : '–'}</strong></div>
      <span class="versus">vs</span>
      <div class="team"><span class="team-tag">Team B</span>${team(b)}<strong${scoreStyle}>${saved ? points - score : '–'}</strong></div>
    </div>
    ${editing ? `<form class="score-form" data-match="${match.id}" novalidate>
      <div class="field-pair">
        <label>Team A points<input name="score" type="text" inputmode="numeric" autocomplete="off" value="${saved ? score : ''}" aria-describedby="score-error"></label>
        <div class="output-field"><span>Team B points</span><output aria-live="polite"${scoreStyle}>${saved ? points - score : '–'}</output></div>
      </div>
      <p class="score-hint">Enter a whole number from 0 to ${points}.</p>
      <p id="score-error" class="inline-error" role="alert"></p>
      <div class="score-actions">${button('Cancel', 'cancel-score', 'plain')}<button class="button primary">Save score</button></div>
    </form>` : active ? button(saved ? 'Edit score' : 'Enter score', 'edit-score', 'secondary score-button',
      'data-id="' + match.id + '" aria-label="' + (saved ? 'Edit' : 'Enter') + ' score for court ' + match.court + '"') : ''}
  </article>`
}

function standingsTable() {
  const names = playerLabels(tournament.players)
  const results = getStandings(tournament, standingsOrder)
  const columns = [
    ['#', 'Rank'], ['Player', 'Player'], ['Pts', 'Total points', 'points'], ['Avg', 'Average points per match', 'average'],
    ['MP', 'Matches played'], ['W', 'Wins'], ['D', 'Draws'], ['L', 'Losses'],
  ]
  return `<table>
    <thead><tr>${columns.map(([short, long, metric]) =>
      `<th scope="col" aria-label="${long}"${metric === standingsOrder ? ' aria-sort="descending"' : ''}>${short}</th>`).join('')}</tr></thead>
    <tbody>
      ${results.map(player => `<tr>
        <td>${player.rank ?? '–'}</td><th scope="row">${escape(names.get(player.id))}</th>
        <td${standingsOrder === 'points' ? ' class="points-cell"' : ''}>${player.points}</td>
        <td${standingsOrder === 'average' ? ' class="points-cell"' : ''}>${player.average === null ? '–' : averageFormatter.format(player.average)}</td>
        <td>${player.played}</td><td>${player.wins}</td><td>${player.draws}</td><td>${player.losses}</td>
      </tr>`).join('')}
    </tbody>
  </table>`
}

function showStandings() {
  const { played, total } = resultProgress(tournament)
  main.innerHTML = tournamentHeading('standings', tournament.status === 'finished' ? 'Final standings' : 'Standings') + `
    <div class="standings-toolbar">
      ${progressBar(played, total)}
      <label class="standings-sort">Order by
        <select id="standings-order">
          <option value="points">Total points</option>
          <option value="average"${standingsOrder === 'average' ? ' selected' : ''}>Average points</option>
        </select>
      </label>
    </div>
    <section class="table-panel" aria-label="Player standings">
      ${standingsTable()}
    </section>
    <p class="table-legend">Pts Total points · Avg Points per match · MP Matches played · W Wins · D Draws · L Losses</p>`
}

function showUnavailable(title, description) {
  main.innerHTML = `<div class="empty-state missing"><h1>${title}</h1><p>${description}</p>
    <a class="button primary" href="#/">Back to tournaments</a></div>`
}

function render() {
  document.title = tournament ? nameOf(tournament) + ' · Aricano' : 'Aricano · Padel Americano'
  if (page === 'library') showLibrary()
  else if (page === 'setup') showSetup()
  else if (page === 'fixtures') showFixtures()
  else if (page === 'standings') showStandings()
  else showUnavailable('Tournament unavailable', 'This tournament could not be found in this browser on this device.')
}

function openRoute(focus = true) {
  const match = location.hash.match(/^#\/tournament\/([\w-]+)\/(setup|fixtures|standings)$/)
  const isLibrary = ['', '#/', '#main'].includes(location.hash)
  try {
    if (match?.[1] !== tournament?.id) standingsOrder = 'points'
    tournament = match ? store.load(match[1]) : null
    page = isLibrary ? 'library' : 'missing'
    if (tournament) {
      page = tournament.status === 'draft' ? 'setup' : match[2] === 'setup' ? 'fixtures' : match[2]
      roundIndex = firstUnscoredRound(tournament)
    }
    editingMatch = null
    render()
    if (focus) {
      main.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  } catch {
    showUnavailable('Browser storage is unavailable', 'Aricano needs access to this browser’s site storage to open tournaments.')
  }
}

function saveChange(change) {
  try {
    const current = store.load(tournament.id)
    if (!current || current.status !== tournament.status || !change(current)) {
      notify('The tournament changed in another tab. This view has been refreshed.', true)
      openRoute(false)
      return false
    }
    tournament = store.save(current)
    return true
  } catch {
    notify('Your change could not be saved. Check that browser storage is available and try again.', true)
    return false
  }
}

function confirmAction(title, detail, action) {
  dialog.querySelector('h2').textContent = title
  dialog.querySelector('p').textContent = detail
  dialog.querySelector('#confirmation-action').textContent = action
  dialog.returnValue = ''
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true })
    dialog.showModal()
  })
}

function setSetting(field, value) {
  if (!saveChange(current => {
    current.settings[field] = value
    if (field === 'points') current.settings.manualPoints = true
    return true
  })) return
  main.querySelector('#setup-error').textContent = ''
  if (field === 'name') {
    main.querySelector('.workspace-name').textContent = value.trim() || 'New tournament'
    document.title = nameOf(tournament) + ' · Aricano'
  } else if (field === 'points') {
    main.querySelector('#auto-points').hidden = false
    const points = main.querySelector('#match-points')
    if (points.value !== value) points.value = value
  } else updateSetupFeedback()
}

function generate() {
  const { settings, players } = tournament
  const { courts, booking, draw, suggestion } = setupAnalysis()
  const points = wholeNumber(settings.manualPoints ? settings.points : suggestion?.recommended)
  const error = main.querySelector('#setup-error')
  if (!settings.name.trim()) error.textContent = 'Enter a tournament name.'
  else if (!settings.date) error.textContent = 'Enter a booking date.'
  else if (!courts) error.textContent = 'Enter a positive whole number of courts.'
  else if (!booking) error.textContent = 'Enter a booking end time later than the start time.'
  else if (players.length < 4 || players.some(player => !player.name.trim())) error.textContent = 'Enter names for at least four players and fill every player row.'
  else if (!draw) error.textContent = 'The roster and teammate restriction cannot form a legal doubles match.'
  else if (!points) error.textContent = 'Enter a positive whole number of points per match.'
  else if (saveChange(current => {
    if (JSON.stringify([current.settings, current.players]) !== JSON.stringify([settings, players])) return false
    current.status = 'active'
    current.settings.name = settings.name.trim()
    current.settings.points = points
    current.players = players.map(player => ({ ...player, name: player.name.trim() }))
    current.rounds = draw.rounds
    return true
  })) {
    location.hash = routeTo(tournament.id, 'fixtures')
  }
}

function browseRound(index) {
  if (!tournament.rounds[index]) return
  roundIndex = index
  editingMatch = null
  showFixtures()
  main.querySelector('#round-title').focus()
}

async function handleAction(control) {
  const { action, id, points } = control.dataset
  clearNotice()

  if (action === 'create' || action === 'copy-players') {
    try {
      const draft = createDraft()
      if (action === 'copy-players') {
        const source = store.load(id)
        if (!source?.players.length) {
          showLibrary()
          main.focus()
          notify('There are no saved players to copy from this tournament.', true)
          return
        }
        draft.players = source.players.map(({ name, gender }) => ({ id: newId(), name, gender }))
      }
      const entry = store.save(draft)
      location.hash = routeTo(entry.id, 'setup')
    } catch {
      notify('A new draft could not be saved. Check that browser storage is available and try again.', true)
    }
  } else if (action === 'delete') {
    const entry = store.load(id)
    if (!entry) return
    const name = nameOf(entry)
    if (!await confirmAction('Delete “' + name + '”?', 'This permanently removes the tournament and its results from this browser.', 'Delete tournament')) return
    try {
      store.remove(id)
      showLibrary()
      main.focus()
      notify('Tournament deleted.')
    } catch {
      notify('The tournament could not be deleted. Try again.', true)
    }
  } else if (action === 'remove-player') {
    const playerId = control.closest('[data-player]').dataset.player
    if (saveChange(current => {
      current.players = current.players.filter(player => player.id !== playerId)
      return true
    })) {
      showSetup()
      main.querySelector('#add-player input').focus()
    }
  } else if (action === 'auto-points') {
    if (saveChange(current => {
      current.settings.manualPoints = false
      current.settings.points = ''
      return true
    })) {
      updateSetupFeedback()
      main.querySelector('#match-points').focus()
    }
  } else if (action === 'pick-points') {
    setSetting('points', points)
    main.querySelector('#match-points').focus()
  } else if (action === 'generate') {
    generate()
  } else if (action === 'export-pdf') {
    const saved = store.load(tournament.id)
    if (!saved?.rounds.length) {
      notify('Generate fixtures before exporting a PDF.', true)
      return
    }
    control.disabled = true
    control.textContent = 'Preparing PDF…'
    try {
      const { saveTournamentPdf } = await import('./tournament-pdf.js')
      saveTournamentPdf(saved)
      notify('Your print sheets are ready.')
    } catch {
      notify('The PDF could not be created. Try again.', true)
    } finally {
      control.disabled = false
      control.textContent = 'Export PDF'
    }
  } else if (action === 'previous' || action === 'next') {
    browseRound(roundIndex + (action === 'next' ? 1 : -1))
  } else if (action === 'edit-score' || action === 'cancel-score') {
    const matchId = id ?? editingMatch
    editingMatch = id ?? null
    showFixtures()
    main.querySelector(editingMatch ? '.score-form input' : '[data-id="' + matchId + '"]').focus()
  } else if (action === 'finish') {
    const tournamentId = tournament.id
    const { played, total } = resultProgress(tournament)
    const detail = played < total
      ? plural(total - played, 'unplayed match') + ' will be left out of the final standings. Saved scores will be kept.'
      : 'All saved scores will count toward the final standings.'
    if (!await confirmAction('Finish “' + nameOf(tournament) + '”?', detail, 'Finish tournament')) return
    if (tournament?.id !== tournamentId) return
    if (saveChange(current => {
      current.status = 'finished'
      return true
    })) location.hash = routeTo(tournament.id, 'standings')
  } else if (action === 'continue') {
    if (saveChange(current => {
      const { played, total } = resultProgress(current)
      if (played !== total) return false
      const { players, settings, rounds } = current
      current.rounds = rounds.concat(generateRotation(players, settings.courts, settings.restrictTeammates, rounds).rounds)
      return true
    })) browseRound(firstUnscoredRound(tournament))
  }
}

main.addEventListener('click', event => {
  const control = event.target.closest('[data-action]')
  if (control) handleAction(control).catch(() => notify('This action could not be completed. Try again.', true))
})

main.addEventListener('change', event => {
  if (event.target.id !== 'standings-order') return
  standingsOrder = event.target.value === 'average' ? 'average' : 'points'
  main.querySelector('.table-panel').innerHTML = standingsTable()
})

main.addEventListener('input', event => {
  const input = event.target
  if (page === 'setup') {
    if (input.matches('[data-setting]')) {
      setSetting(input.dataset.setting, input.type === 'checkbox' ? input.checked : input.value)
    } else if (input.matches('[data-player-field]')) {
      const id = input.closest('[data-player]').dataset.player
      if (saveChange(current => {
        const player = current.players.find(entry => entry.id === id)
        if (!player) return false
        player[input.dataset.playerField] = input.value
        return true
      })) {
        main.querySelector('#setup-error').textContent = ''
        updateSetupFeedback()
      }
    }
  } else if (input.matches('.score-form input')) {
    const points = Number(tournament.settings.points)
    const score = wholeNumber(input.value, 0)
    const valid = score !== null && score <= points
    const output = input.form.querySelector('output')
    output.value = valid ? points - score : '–'
    output.classList.toggle('score-value', valid)
    input.form.querySelector('#score-error').textContent = ''
    input.removeAttribute('aria-invalid')
  }
})

main.addEventListener('submit', event => {
  const form = event.target
  event.preventDefault()
  clearNotice()
  if (form.id === 'add-player') {
    const name = form.elements.player.value.trim()
    if (!name) {
      form.elements.player.focus()
      return
    }
    if (saveChange(current => {
      current.players.push({ id: newId(), name, gender: 'man' })
      return true
    })) {
      showSetup()
      main.querySelector('#add-player input').focus()
    }
  } else if (form.matches('.score-form')) {
    const matchId = form.dataset.match
    const score = wholeNumber(form.elements.score.value, 0)
    if (score === null || score > tournament.settings.points) {
      form.querySelector('#score-error').textContent = 'Enter a whole number from 0 to ' + tournament.settings.points + '.'
      form.elements.score.setAttribute('aria-invalid', 'true')
      form.elements.score.focus()
      return
    }
    if (saveChange(current => {
      if (!current.rounds[roundIndex]?.matches.some(match => match.id === matchId)) return false
      current.results[matchId] = score
      return true
    })) {
      editingMatch = null
      showFixtures()
      main.querySelector('[data-id="' + matchId + '"]').focus()
      notify('Score saved.')
    }
  }
})

document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault()
  main.focus()
})
window.addEventListener('hashchange', () => openRoute())
window.addEventListener('storage', event => {
  if (event.key && !event.key.startsWith(TOURNAMENT_PREFIX)) return
  if (page === 'library' || page === 'standings' || event.key === null) openRoute(false)
})

try {
  store = tournamentStore(window.localStorage)
  openRoute(false)
} catch {
  showUnavailable('Browser storage is unavailable', 'Aricano needs access to this browser’s site storage to open tournaments.')
}
