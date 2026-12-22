import {
  assessRoster, bookingTime, BREAK_SECONDS, firstUnscoredRound, formatClock, generateRotation, generateTimedDraw,
  getStandings, matchScore, playerLabels, pointsSuggestion, RALLY_SECONDS, restingPlayers, resultProgress, roundTiming,
  timedDrawPlan, timedDurations, wholeNumber,
} from './tournament.js'
import { createDraft, newId, TOURNAMENT_PREFIX, tournamentStore } from './storage.js'
import { mountInstallPrompt, translateInstallPrompt } from './install.js'
import { DEFAULT_LANGUAGE, textFor, translateMarkup } from './i18n.js'

const main = document.querySelector('main')
const toast = document.querySelector('#toast')
const dialog = document.querySelector('#confirmation')
const languagePicker = document.querySelector('#language')
const languageKey = 'marcocano:language'
const brandTitle = 'Marcocano · Padel Americano'
const genderOptions = ['man', 'woman']
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character])
const routeTo = (id, page) => '#/tournament/' + encodeURIComponent(id) + '/' + page
const nameOf = tournament => tournament.settings.name.trim() || copy.untitledTournament
const displayDate = value => dayFormatter.format(new Date(value.length === 10 ? value + 'T12:00:00' : value))

let language = DEFAULT_LANGUAGE
let copy
let dayFormatter
let averageFormatter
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
        <h1 id="library-title">${copy.heroTitle}</h1>
        <p>${copy.heroIntro}</p>
        ${button('<span aria-hidden="true">+</span> ' + copy.newTournament, 'create', 'primary')}
      </div>
    </section>
    <section class="library" aria-labelledby="saved-title">
      <div class="section-heading">
        <h2 id="saved-title">${copy.savedTournaments}</h2>
        <span class="count">${entries.length}</span>
      </div>
      ${entries.length ? '<ul class="tournament-list">' + entries.map(renderEntry).join('') + '</ul>' : `
        <div class="empty-state">
          <span class="court-icon" aria-hidden="true"></span>
          <h3>${copy.noTournaments}</h3>
          <p>${copy.createFirstDraw}</p>
        </div>`}
    </section>
    <footer class="local-note"><span class="device-icon" aria-hidden="true"></span>
      <p>${copy.localStorageNote}</p>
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
      <p><time>${escape(displayDate(entry.settings.date || entry.createdAt))}</time> · ${copy.playerCount(entry.players.length)}</p>
    </div>
    <span class="status ${entry.status}">${copy[entry.status]}</span>
    <div class="entry-actions">
      <a class="button secondary" href="${routeTo(entry.id, destination)}" aria-label="${copy.openTournament(name)}">${copy.open}</a>
      ${entry.players.length ? button(copy.copyPlayers, 'copy-players', 'secondary', entryId + ' aria-label="' + copy.copyFrom(name) + '"') : ''}
      ${button(copy.delete, 'delete', 'plain danger', entryId + ' aria-label="' + copy.deleteEntry(name) + '"')}
    </div>
  </li>`
}

function tournamentHeading(current, title) {
  return `<div class="workspace-heading">
    <p class="eyebrow"><a href="#/">${copy.tournaments}</a><span aria-hidden="true">/</span><span class="workspace-name">${escape(tournament.settings.name.trim() || copy.newTournament)}</span></p>
    <div class="title-row"><h1>${title}</h1><span class="status ${tournament.status}">${copy[tournament.status]}</span></div>
    ${tournament.status === 'draft' ? '' : `<div class="workspace-navigation">
      <nav class="tabs" aria-label="${copy.tournament}">
        ${['fixtures', 'standings'].map(key =>
          `<a href="${routeTo(tournament.id, key)}"${current === key ? ' aria-current="page"' : ''}>${copy[key]}</a>`
        ).join('')}
      </nav>
      ${button(copy.exportPdf, 'export-pdf')}
    </div>`}
  </div>`
}

function renderPlayer(player, index) {
  const name = escape(player.name)
  return `<li class="player-row" data-player="${escape(player.id)}">
    <input class="player-name" aria-label="${copy.playerNameLabel(index + 1)}" data-player-field="name" value="${name}" placeholder="${copy.playerName}" autocomplete="off">
    <select aria-label="${copy.playerGender(index + 1)}" data-player-field="gender">
      ${genderOptions.map(value => `<option value="${value}"${player.gender === value ? ' selected' : ''}>${copy[value]}</option>`).join('')}
    </select>
    ${button('<span aria-hidden="true">×</span>', 'remove-player', 'icon', 'aria-label="' + copy.removePlayer(index + 1) + '"')}
  </li>`
}

function showSetup() {
  const settings = tournament.settings
  main.innerHTML = tournamentHeading('setup', copy.setup) + `
    <div class="setup-grid">
      <section class="panel booking-panel">
        <fieldset class="play-format">
          <legend>${copy.playFormat}</legend>
          <div class="field-pair">
            <label>
              <input type="radio" name="draw-mode" data-setting="drawMode" value="rotation"${settings.drawMode === 'timed' ? '' : ' checked'}>
              ${copy.playByPoints}
            </label>
            <label>
              <input type="radio" name="draw-mode" data-setting="drawMode" value="timed"${settings.drawMode === 'timed' ? ' checked' : ''}>
              ${copy.playByTime}
            </label>
          </div>
        </fieldset>
        <div id="rotation-settings">
          <div id="booking-feedback"></div>
          <div class="points-control">
            <label>${copy.pointsPerMatch}<input id="match-points" data-setting="points" type="number" inputmode="numeric" min="1" step="1" placeholder="${copy.choosePoints}"></label>
            ${button(copy.useSuggestion, 'auto-points', 'plain', 'id="auto-points"')}
          </div>
        </div>
        <div id="timed-settings" hidden>
          <div class="fields">
            <label>${copy.matchMinutes}<input data-setting="matchMinutes" type="number" inputmode="numeric" min="1" step="1" value="${escape(settings.matchMinutes)}"></label>
            <div class="field-pair">
              <label>${copy.breakDuration}<input data-setting="breakDuration" type="number" inputmode="numeric" min="0" step="1" value="${escape(settings.breakDuration)}"></label>
              <label>${copy.breakUnit}<select data-setting="breakUnit">
                <option value="seconds">${copy.seconds}</option>
                <option value="minutes"${settings.breakUnit === 'minutes' ? ' selected' : ''}>${copy.minutes}</option>
              </select></label>
            </div>
          </div>
          <div id="timed-feedback" aria-live="polite"></div>
        </div>
      </section>
      <section class="panel">
        <h2>${copy.tournamentDetails}</h2>
        <div class="fields">
          <label>${copy.tournamentName}<input id="tournament-name" data-setting="name" value="${escape(settings.name)}" placeholder="${copy.exampleName}" autocomplete="off"></label>
          <div class="field-pair">
            <label>${copy.bookingDate}<input type="date" data-setting="date" value="${escape(settings.date)}"></label>
            <label>${copy.courts}<input type="number" inputmode="numeric" min="1" step="1" data-setting="courts" value="${escape(settings.courts)}"></label>
          </div>
          <div class="field-pair">
            <label>${copy.bookingStart}<input type="time" data-setting="start" value="${escape(settings.start)}"></label>
            <label>${copy.bookingEnd}<input type="time" data-setting="end" value="${escape(settings.end)}"></label>
          </div>
          <label class="check-row">
            <input type="checkbox" data-setting="restrictTeammates" ${settings.restrictTeammates ? 'checked' : ''}>
            <span><strong>${copy.restrictTeammates}</strong><small>${copy.restrictionHint}</small></span>
          </label>
        </div>
      </section>
      <section class="panel">
        <div class="section-heading"><h2>${copy.players}</h2><span class="count">${tournament.players.length}</span></div>
        ${tournament.players.length ? `<ul class="player-list">${tournament.players.map(renderPlayer).join('')}</ul>`
          : `<p class="muted roster-empty">${copy.minimumPlayers}</p>`}
        <form class="add-player" id="add-player">
          <input name="player" aria-label="${copy.newPlayerName}" placeholder="${copy.playerName}" autocomplete="off" required>
          <button class="button secondary">${copy.addPlayer}</button>
        </form>
        <div id="roster-feedback"></div>
      </section>
    </div>
    <div class="page-actions">
      <p id="setup-error" role="alert"></p>
      ${button(copy.generateFixtures, 'generate', 'primary')}
    </div>`
  updateSetupFeedback()
}

function setupAnalysis() {
  const { players, settings } = tournament
  const courts = wholeNumber(settings.courts)
  const booking = bookingTime(settings)
  const roster = assessRoster(players, settings.restrictTeammates)
  if (settings.drawMode === 'timed') {
    const timing = timedDurations(settings)
    const plan = booking && timing ? timedDrawPlan(roster, courts, booking, timing) : null
    return { courts, booking, roster, timing, plan }
  }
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
  const analysis = setupAnalysis()
  const { booking, roster, draw, suggestion, plan } = analysis
  const timed = tournament.settings.drawMode === 'timed'
  main.querySelector('#rotation-settings').hidden = timed
  main.querySelector('#timed-settings').hidden = !timed
  const rosterFeedback = main.querySelector('#roster-feedback')
  if (tournament.players.length >= 4 && !roster.capacity) {
    rosterFeedback.innerHTML = `<p class="hint warning">${copy.restrictionWarning}</p>`
  } else if (!timed && roster.capacity && roster.unavailable.length) {
    const names = playerLabels(tournament.players, copy.unnamedPlayer)
    rosterFeedback.innerHTML = `<details class="hint"><summary>${copy.unavailablePartnerships(roster.unavailable.length)}</summary>
      <p>${copy.unavailableHint}</p>
      <ul>${roster.unavailable.map(pair => '<li>' + pair.map(id => escape(names.get(id))).join(' + ') + '</li>').join('')}</ul>
    </details>`
  } else {
    rosterFeedback.textContent = ''
  }

  if (timed) {
    const feedback = main.querySelector('#timed-feedback')
    if (plan?.roundCount) {
      feedback.innerHTML = `<p class="recommendation"><strong>${copy.timedMatchesPerPlayer(plan.matchesPerPlayer)}</strong>
        ${copy.roundsInDraw(plan.roundCount)} · ${copy.plannedFinish(formatClock(plan.finish, copy.daySuffix, true))}</p>`
    } else {
      feedback.innerHTML = `<p class="hint">${timedSetupMessage(analysis)}</p>`
    }
    return
  }

  const feedback = main.querySelector('#booking-feedback')
  const pace = copy.estimatePace(RALLY_SECONDS, BREAK_SECONDS)
  if (suggestion) {
    feedback.innerHTML = `<p class="recommendation${suggestion.recommended ? '' : ' warning'}">
      ${suggestion.recommended
        ? `<strong>${copy.suggestedPoints(suggestion.recommended)}</strong> · ${copy.roundsFit(draw.rounds.length)}`
        : `<strong>${copy.drawExceedsBooking}</strong> · ${copy.roundsInDraw(draw.rounds.length)}`}
      </p>
      <ul class="point-options" aria-label="${copy.fitByPointTotal}">
        ${suggestion.options.map(({ points, fit }) => `<li>
          ${button(`<strong>${copy.shortPoints(points)}</strong><small>${copy.shortRoundsFit(fit)}</small>`,
            'pick-points', 'point-option', 'data-points="' + points + '"')}
        </li>`).join('')}
      </ul><p class="hint">${pace}</p>`
  } else {
    feedback.innerHTML = `<p class="hint">${booking
      ? copy.suggestionRequirements
      : copy.sameDayBooking}</p><p class="hint">${pace}</p>`
  }
  const input = main.querySelector('#match-points')
  const points = tournament.settings.manualPoints ? tournament.settings.points : suggestion?.recommended ?? ''
  if (input.value !== String(points)) input.value = points
  main.querySelector('#auto-points').hidden = !tournament.settings.manualPoints
}

function timedSetupMessage({ courts, booking, roster, timing, plan }) {
  if (!booking) return copy.sameDayBooking
  if (!timing) return copy.timingRequired
  if (!courts || !roster.capacity) return copy.timedRequirements
  if (!plan) return copy.timedRestriction
  return copy.timedBookingTooShort(plan.availableRounds, plan.minimumRounds)
}

function progressBar(played, total) {
  return `<div class="progress-strip"><progress value="${played}" max="${total}" aria-label="${copy.resultsSaved}"></progress>
    <span>${copy.resultCount(played, total)}</span></div>`
}

function showFixtures() {
  const current = tournament.rounds[roundIndex]
  const names = playerLabels(tournament.players, copy.unnamedPlayer)
  const onBreak = restingPlayers(tournament.players, current)
  const { played, total } = resultProgress(tournament)
  const { settings } = tournament
  const timed = settings.drawMode === 'timed'
  const timing = timed ? timedDurations(settings) : null
  const { start, overrun } = roundTiming(bookingTime(settings), Number(settings.points), roundIndex, timing)
  const active = tournament.status === 'active'
  const lastRound = roundIndex === tournament.rounds.length - 1
  main.innerHTML = tournamentHeading('fixtures', copy.fixtures) + `
    ${progressBar(played, total)}
    <section aria-labelledby="round-title">
      <div class="round-heading">
        <div>
          <p class="eyebrow">${timed ? copy.timedMatchLength(settings.matchMinutes) : copy.rotationAndPoints(current.rotation, settings.points)}</p>
          <h2 id="round-title" tabindex="-1">${copy.round(current.number)} <span>· ${formatClock(start, copy.daySuffix, timed)}</span></h2>
        </div>
        ${overrun ? `<span class="status overrun">${copy.pastBookingEnd}</span>` : ''}
      </div>
      <div class="matches">${current.matches.map(match => renderMatch(match, names, active)).join('')}</div>
      <aside class="break-panel">
        <h3>${copy.onBreak}</h3>
        ${onBreak.length ? '<ul>' + onBreak.map(player => '<li>' + escape(names.get(player.id)) + '</li>').join('') + '</ul>'
          : `<p>${copy.everyonePlaying}</p>`}
      </aside>
      <nav class="round-nav" aria-label="${copy.rounds}">
        ${button(copy.previousRound, 'previous', 'secondary', roundIndex === 0 ? 'disabled' : '')}
        <span>${current.number} / ${tournament.rounds.length}</span>
        ${button(copy.nextRound, 'next', 'secondary', lastRound ? 'disabled' : '')}
      </nav>
    </section>
    ${active ? `<div class="page-actions fixture-actions">
      ${button(copy.finishTournament, 'finish', 'secondary')}
      ${!timed && played === total ? button(copy.anotherRotation, 'continue', 'primary') : ''}
    </div>` : ''}`
}

function renderMatch(match, names, active) {
  const [a, b] = match.teams
  const score = matchScore(tournament, match.id)
  const timed = tournament.settings.drawMode === 'timed'
  const points = Number(tournament.settings.points)
  const saved = score !== null
  const scoreStyle = saved ? ' class="score-value"' : ''
  const editing = editingMatch === match.id && active
  const team = ids => ids.map(id => '<span>' + escape(names.get(id)) + '</span>').join('')
  return `<article class="match panel" aria-labelledby="court-${match.id}">
    <div class="court-heading">
      <h3 id="court-${match.id}">${copy.court(match.court)}</h3>
      <span class="status ${saved ? 'saved' : 'unplayed'}">${saved ? copy.scoreSavedStatus : copy.unplayed}</span>
    </div>
    <div class="scoreboard">
      <div class="team"><span class="team-tag">${copy.teamA}</span>${team(a)}<strong${scoreStyle}>${score?.[0] ?? '–'}</strong></div>
      <span class="versus">${copy.versus}</span>
      <div class="team"><span class="team-tag">${copy.teamB}</span>${team(b)}<strong${scoreStyle}>${score?.[1] ?? '–'}</strong></div>
    </div>
    ${editing ? `<form class="score-form" data-match="${match.id}" novalidate>
      <div class="field-pair">
        <label>${copy.teamAPoints}<input name="score" type="text" inputmode="numeric" autocomplete="off" value="${score?.[0] ?? ''}" aria-describedby="score-error"></label>
        ${timed
          ? `<label>${copy.teamBPoints}<input name="score-b" type="text" inputmode="numeric" autocomplete="off" value="${score?.[1] ?? ''}" aria-describedby="score-error"></label>`
          : `<div class="output-field"><span>${copy.teamBPoints}</span><output aria-live="polite"${scoreStyle}>${score?.[1] ?? '–'}</output></div>`}
      </div>
      ${timed ? '' : `<p class="score-hint">${copy.scoreRange(points)}</p>`}
      <p id="score-error" class="inline-error" role="alert"></p>
      <div class="score-actions">${button(copy.cancel, 'cancel-score', 'plain')}<button class="button primary">${copy.saveScore}</button></div>
    </form>` : active ? button(saved ? copy.editScore : copy.enterScore, 'edit-score', 'secondary score-button',
      `data-id="${match.id}" aria-label="${saved ? copy.editCourtScore(match.court) : copy.enterCourtScore(match.court)}"`) : ''}
  </article>`
}

function standingsTable() {
  const names = playerLabels(tournament.players, copy.unnamedPlayer)
  const results = getStandings(tournament, standingsOrder)
  const columns = [
    ['#', copy.rank], [copy.player, copy.player],
    [copy.pointsAbbr, copy.totalPoints, 'points'], [copy.averageAbbr, copy.averagePerMatch, 'average'],
    [copy.playedAbbr, copy.matchesPlayed], [copy.winsAbbr, copy.wins], [copy.drawsAbbr, copy.draws], [copy.lossesAbbr, copy.losses],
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
  main.innerHTML = tournamentHeading('standings', tournament.status === 'finished' ? copy.finalStandings : copy.standings) + `
    <div class="standings-toolbar">
      ${progressBar(played, total)}
      <label class="standings-sort">${copy.orderBy}
        <select id="standings-order">
          <option value="points">${copy.totalPoints}</option>
          <option value="average"${standingsOrder === 'average' ? ' selected' : ''}>${copy.averagePoints}</option>
        </select>
      </label>
    </div>
    <section class="table-panel" aria-label="${copy.standings}">
      ${standingsTable()}
    </section>
    <p class="table-legend">${copy.tableLegend}</p>`
}

function showUnavailable(title, description) {
  main.innerHTML = `<div class="empty-state missing"><h1>${title}</h1><p>${description}</p>
    <a class="button primary" href="#/">${copy.backToTournaments}</a></div>`
}

function applyLanguage() {
  copy = textFor(language)
  dayFormatter = new Intl.DateTimeFormat(language, { dateStyle: 'medium' })
  averageFormatter = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  document.documentElement.lang = language
  document.querySelector('meta[name="description"]').content = copy.description
  languagePicker.value = language
  translateMarkup(document, copy)
  translateInstallPrompt(copy)
}

function render() {
  document.title = tournament ? nameOf(tournament) + ' · Marcocano' : brandTitle
  if (page === 'library') showLibrary()
  else if (page === 'setup') showSetup()
  else if (page === 'fixtures') showFixtures()
  else if (page === 'standings') showStandings()
  else if (page === 'storage-unavailable') showUnavailable(copy.storageUnavailable, copy.storageRequired)
  else showUnavailable(copy.tournamentUnavailable, copy.tournamentMissing)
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
    page = 'storage-unavailable'
    render()
  }
}

function saveChange(change) {
  try {
    const current = store.load(tournament.id)
    if (!current || current.status !== tournament.status || !change(current)) {
      notify(copy.changedElsewhere, true)
      openRoute(false)
      return false
    }
    tournament = store.save(current)
    return true
  } catch {
    notify(copy.saveFailed, true)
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
    main.querySelector('.workspace-name').textContent = value.trim() || copy.newTournament
    document.title = nameOf(tournament) + ' · Marcocano'
  } else if (field === 'points') {
    main.querySelector('#auto-points').hidden = false
    const points = main.querySelector('#match-points')
    if (points.value !== value) points.value = value
  } else updateSetupFeedback()
}

function generate() {
  const { settings, players } = tournament
  const analysis = setupAnalysis()
  const { courts, booking, roster, draw, suggestion, plan } = analysis
  const timed = settings.drawMode === 'timed'
  const points = wholeNumber(settings.manualPoints ? settings.points : suggestion?.recommended)
  const error = main.querySelector('#setup-error')
  if (!settings.name.trim()) error.textContent = copy.nameRequired
  else if (!settings.date) error.textContent = copy.dateRequired
  else if (!courts) error.textContent = copy.courtsRequired
  else if (!booking) error.textContent = copy.bookingEndRequired
  else if (players.length < 4 || players.some(player => !player.name.trim())) error.textContent = copy.playersRequired
  else if (!roster.capacity) error.textContent = copy.drawUnavailable
  else if (timed && !plan?.roundCount) error.textContent = timedSetupMessage(analysis)
  else if (!timed && !points) error.textContent = copy.pointsRequired
  else if (saveChange(current => {
    if (JSON.stringify([current.settings, current.players]) !== JSON.stringify([settings, players])) return false
    current.status = 'active'
    current.settings.name = settings.name.trim()
    if (!timed) current.settings.points = points
    current.players = players.map(player => ({ ...player, name: player.name.trim() }))
    current.rounds = timed ? generateTimedDraw(players, roster, plan) : draw.rounds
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
          notify(copy.nobodyToCopy, true)
          return
        }
        draft.players = source.players.map(({ name, gender }) => ({ id: newId(), name, gender }))
      }
      const entry = store.save(draft)
      location.hash = routeTo(entry.id, 'setup')
    } catch {
      notify(copy.draftSaveFailed, true)
    }
  } else if (action === 'delete') {
    const entry = store.load(id)
    if (!entry) return
    const name = nameOf(entry)
    if (!await confirmAction(copy.confirmDelete(name), copy.deleteDetails, copy.deleteTournament)) return
    try {
      store.remove(id)
      showLibrary()
      main.focus()
      notify(copy.tournamentDeleted)
    } catch {
      notify(copy.deleteFailed, true)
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
      notify(copy.fixturesBeforeExport, true)
      return
    }
    control.disabled = true
    control.textContent = copy.preparingPdf
    try {
      const { saveTournamentPdf } = await import('./tournament-pdf.js')
      saveTournamentPdf(saved, language)
      notify(copy.pdfReady)
    } catch {
      notify(copy.pdfFailed, true)
    } finally {
      control.disabled = false
      control.textContent = copy.exportPdf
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
      ? copy.unfinishedMatches(total - played)
      : copy.finishedMatches
    if (!await confirmAction(copy.confirmFinish(nameOf(tournament)), detail, copy.finishTournament)) return
    if (tournament?.id !== tournamentId) return
    if (saveChange(current => {
      current.status = 'finished'
      return true
    })) location.hash = routeTo(tournament.id, 'standings')
  } else if (action === 'continue') {
    if (saveChange(current => {
      const { played, total } = resultProgress(current)
      if (current.settings.drawMode === 'timed' || played !== total) return false
      const { players, settings, rounds } = current
      current.rounds = rounds.concat(generateRotation(players, settings.courts, settings.restrictTeammates, rounds).rounds)
      return true
    })) browseRound(firstUnscoredRound(tournament))
  }
}

main.addEventListener('click', event => {
  const control = event.target.closest('[data-action]')
  if (control) handleAction(control).catch(() => notify(copy.actionFailed, true))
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
    const output = input.form.querySelector('output')
    if (output) {
      const points = Number(tournament.settings.points)
      const score = wholeNumber(input.value, 0)
      const valid = score !== null && score <= points
      output.value = valid ? points - score : '–'
      output.classList.toggle('score-value', valid)
    }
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
    const timed = tournament.settings.drawMode === 'timed'
    const first = form.elements.score
    const second = form.elements['score-b']
    const score = wholeNumber(first.value, 0)
    const otherScore = timed ? wholeNumber(second.value, 0) : null
    const invalid = score === null || (!timed && score > tournament.settings.points) ? first
      : timed && otherScore === null ? second : null
    if (invalid) {
      form.querySelector('#score-error').textContent = timed ? copy.timedScoresRequired : copy.scoreRange(tournament.settings.points)
      invalid.setAttribute('aria-invalid', 'true')
      invalid.focus()
      return
    }
    if (saveChange(current => {
      if (!current.rounds[roundIndex]?.matches.some(match => match.id === matchId)) return false
      current.results[matchId] = timed ? [score, otherScore] : score
      return true
    })) {
      editingMatch = null
      showFixtures()
      main.querySelector('[data-id="' + matchId + '"]').focus()
      notify(copy.scoreSaved)
    }
  }
})

languagePicker.addEventListener('change', () => {
  const selector = page === 'setup' ? '#add-player input' : '.score-form input'
  const pendingValues = Array.from(main.querySelectorAll(selector), input => input.value)
  language = languagePicker.value
  try {
    localStorage.setItem(languageKey, language)
  } catch {
    // The chosen language still applies to the current page.
  }
  clearNotice()
  applyLanguage()
  render()
  main.querySelectorAll(selector).forEach((input, index) => {
    if (pendingValues[index] === undefined) return
    input.value = pendingValues[index]
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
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
  const preference = localStorage.getItem(languageKey)
  if (preference === 'en' || preference === 'de') language = preference
} catch {
  // Default to German even when browser storage is disabled.
}

applyLanguage()
try {
  store = tournamentStore(window.localStorage)
  openRoute(false)
} catch {
  page = 'storage-unavailable'
  render()
}
