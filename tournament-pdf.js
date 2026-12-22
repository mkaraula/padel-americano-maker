import './assets/vendor/jspdf.umd.min.js'
import { textFor } from './i18n.js'
import { bookingTime, formatClock, playerLabels, restingPlayers, roundTiming, timedDurations } from './tournament.js'

const MARGIN = 12
const WIDTH = 186
const RIGHT = MARGIN + WIDTH
const BOTTOM = 281
const ROUND_HEADER = 6.5
const TABLE_HEADER = 6.5
const ROW_PADDING = 2
const FIXTURE_COLUMNS = [17, 64, 20, 20, 65]
const RESULT_COLUMNS = [15, 76, 18, 22, 18, 18, 19]
const segmenter = Intl.Segmenter && new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function cleanText(value) {
  return String(value).normalize('NFC').replace(/[\s\p{Cc}]+/gu, ' ').trim()
}

function characters(text) {
  return segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text)
}

function wrap(text, width, measure, maxLines) {
  if (measure(text) <= width) return [text]
  const lines = []
  let line = ''
  for (const word of text.split(' ')) {
    const joined = line ? line + ' ' + word : word
    if (measure(joined) <= width) {
      line = joined
      continue
    }

    if (line) lines.push(line)
    line = ''
    if (measure(word) <= width) {
      line = word
      continue
    }

    for (const character of characters(word)) {
      if (line && measure(line + character) > width) {
        lines.push(line)
        line = ''
      }
      line += character
    }
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines

  const last = characters(lines[maxLines - 1])
  while (last.length && measure(last.join('') + '...') > width) last.pop()
  return [...lines.slice(0, maxLines - 1), last.join('') + '...']
}

function textPainter(doc) {
  const pixelsPerMm = 12
  const labels = new Map()
  let measuringContext
  let nextImage = 1

  function setFont(size, bold) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal')
    doc.setFontSize(size)
  }

  function label(value, width, size, maxLines, bold = false) {
    const content = cleanText(value)
    const key = JSON.stringify([content, width, size, maxLines, bold])
    if (labels.has(key)) return labels.get(key)
    const lineHeight = size * 25.4 / 72 * 1.25
    const raster = /[^ -~]/.test(content)
    let measure
    let font
    if (raster) {
      // Use browser font fallback to retain characters outside the PDF's built-in font.
      measuringContext ??= document.createElement('canvas').getContext('2d')
      font = (bold ? '700 ' : '400 ') + (size * 25.4 / 72 * pixelsPerMm) + 'px system-ui, sans-serif'
      measuringContext.font = font
      measure = text => measuringContext.measureText(text).width / pixelsPerMm
    } else {
      setFont(size, bold)
      measure = text => doc.getTextWidth(text)
    }

    const lines = wrap(content, width, measure, maxLines)
    const height = lineHeight * lines.length
    const prepared = { lines, size, bold, lineHeight, height }
    if (raster) {
      const image = document.createElement('canvas')
      image.width = Math.ceil(Math.max(...lines.map(measure)) * pixelsPerMm) + 4
      image.height = Math.ceil(height * pixelsPerMm)
      const context = image.getContext('2d')
      context.font = font
      context.fillStyle = '#141414'
      context.textBaseline = 'top'
      lines.forEach((line, index) => context.fillText(line, 2, index * lineHeight * pixelsPerMm))
      Object.assign(prepared, { image, alias: 'label-' + nextImage++ })
    }
    labels.set(key, prepared)
    return prepared
  }

  function print(prepared, x, y) {
    if (prepared.image) {
      const { image, alias } = prepared
      doc.addImage(image, 'PNG', x, y, image.width / pixelsPerMm, image.height / pixelsPerMm, alias, 'FAST')
      return
    }
    setFont(prepared.size, prepared.bold)
    prepared.lines.forEach((line, index) => doc.text(line, x, y + prepared.lineHeight * index, { baseline: 'top' }))
  }

  function text(value, x, y, size = 9.5, bold = false, align = 'left') {
    setFont(size, bold)
    doc.text(String(value), x, y, { baseline: 'top', align })
  }

  return { label, print, text }
}

export function createTournamentPdf(tournament, language = 'en') {
  const { jsPDF } = globalThis.jspdf
  const doc = new jsPDF({ format: 'a4', unit: 'mm', compress: true })
  const { label, print, text } = textPainter(doc)
  const { settings, players, rounds } = tournament
  const copy = textFor(language)
  const name = cleanText(settings.name) || copy.untitledTournament
  const names = playerLabels(players, copy.unnamedPlayer)
  const booking = bookingTime(settings)
  const timed = settings.drawMode === 'timed'
  const durations = timed ? timedDurations(settings) : null
  const matchFormat = timed ? copy.timedMatchLength(settings.matchMinutes) : copy.pdfPoints(settings.points)
  const title = label(name, WIDTH, 21, 2, true)
  const date = settings.date || tournament.createdAt.slice(0, 10)
  const displayDate = language === 'de' ? date.split('-').reverse().join('.') : date
  doc.setProperties({ title: name + ' - ' + copy.pdfTitle, creator: 'Marcocano' })
  doc.setTextColor(20)
  doc.setDrawColor(110)
  doc.setLineWidth(.2)

  let started = false
  let y
  let contentTop

  function beginPage(section, instructions) {
    if (started) doc.addPage()
    started = true
    text('MARCOCANO', MARGIN, 11, 9, true)
    text(section.toLocaleUpperCase(language), RIGHT, 11, 9, true, 'right')
    print(title, MARGIN, 17)
    y = 17 + title.height + 2
    text(displayDate + '  |  ' + settings.start + '-' + settings.end + '  |  '
      + copy.playerCount(players.length) + '  |  ' + matchFormat, MARGIN, y)
    text(instructions, MARGIN, y + 5.5)
    y += 13
    contentTop = y
  }

  function cells(columns, height, fillCell) {
    doc.rect(MARGIN, y, WIDTH, height)
    let x = MARGIN
    columns.forEach((width, index) => {
      if (index) doc.line(x, y, x, y + height)
      fillCell(x, index, width)
      x += width
    })
    y += height
  }

  function tableHeader(columns, titles, alignLeft) {
    cells(columns, TABLE_HEADER, (x, index, width) => {
      const left = alignLeft.includes(index)
      text(titles[index], x + (left ? ROW_PADDING : width / 2), y + 1.6, 9, true, left ? 'left' : 'center')
    })
  }

  function roundHeader(round, timing, continued) {
    text(copy.round(round.number) + (continued ? copy.pdfContinued : ''), MARGIN, y, 12, true)
    const note = (round.rotation > 1 ? copy.pdfRotation(round.rotation) + '  |  ' : '')
      + (timed ? '' : copy.pdfEstimate) + formatClock(timing.start, copy.daySuffix, timed) + (timing.overrun ? '  |  ' + copy.pastBookingEnd : '')
    text(note, RIGHT, y + .5, 9, false, 'right')
    y += ROUND_HEADER
    tableHeader(FIXTURE_COLUMNS, copy.pdfFixtureColumns, [1, 4])
  }

  function fixturesPage() {
    beginPage(copy.fixtures, timed ? copy.pdfTimedInstructions : copy.pdfFixturesInstructions(settings.points))
  }

  fixturesPage()
  rounds.forEach((round, index) => {
    const timing = roundTiming(booking, Number(settings.points), index, durations)
    const resting = restingPlayers(players, round)
    const breakNote = resting.length
      ? label(copy.onBreak + '   |   ' + resting.map(player => names.get(player.id)).join(', '), WIDTH, 9, 5)
      : null
    const breakSpace = breakNote ? breakNote.height + 2 : 0
    const rows = round.matches.map(match => {
      const teams = match.teams.map((team, side) => team.map(id => label(
        names.get(id), FIXTURE_COLUMNS[side === 0 ? 1 : 4] - ROW_PADDING * 2, 10, 3,
      )))
      const height = Math.max(13, ...teams.map(team => team[0].height + team[1].height + ROW_PADDING * 2))
      return { court: match.court, teams, height }
    })
    const headerSpace = ROUND_HEADER + TABLE_HEADER
    const roundSpace = headerSpace + rows.reduce((total, row) => total + row.height, 0) + breakSpace
    const firstRowSpace = headerSpace + rows[0].height + (rows.length === 1 ? breakSpace : 0)
    if ((roundSpace <= BOTTOM - contentTop && y + roundSpace > BOTTOM) || y + firstRowSpace > BOTTOM) {
      fixturesPage()
    }
    roundHeader(round, timing, false)
    rows.forEach(({ court, teams, height }, rowIndex) => {
      if (y + height + (rowIndex === rows.length - 1 ? breakSpace : 0) > BOTTOM) {
        fixturesPage()
        roundHeader(round, timing, true)
      }
      cells(FIXTURE_COLUMNS, height, (x, column, width) => {
        if (column === 0) text(court, x + width / 2, y + ROW_PADDING, 10, false, 'center')
        if (column === 1 || column === 4) {
          const [first, second] = teams[column === 1 ? 0 : 1]
          print(first, x + ROW_PADDING, y + ROW_PADDING)
          print(second, x + ROW_PADDING, y + ROW_PADDING + first.height)
        }
      })
    })
    if (breakNote) print(breakNote, MARGIN, y + 2)
    y += breakSpace + 5
  })

  function resultsHeader() {
    beginPage(copy.pdfResults, copy.pdfResultsInstructions)
    tableHeader(RESULT_COLUMNS, copy.pdfResultColumns, [1])
  }

  resultsHeader()
  for (const player of [...names.values()].sort((a, b) => a.localeCompare(b, language))) {
    const entry = label(player, RESULT_COLUMNS[1] - ROW_PADDING * 2, 11, 3)
    const height = Math.max(12, entry.height + ROW_PADDING * 2)
    if (y + height > BOTTOM) resultsHeader()
    cells(RESULT_COLUMNS, height, (x, column) => {
      if (column === 1) print(entry, x + ROW_PADDING, y + (height - entry.height) / 2)
    })
  }

  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    text(page + ' / ' + pages, RIGHT, 287, 8.5, false, 'right')
  }
  return doc
}

export function saveTournamentPdf(tournament, language = 'en') {
  const name = cleanText(tournament.settings.name).replace(/[<>:"/\\|?*]/g, '-')
    .slice(0, 100).replace(/[. ]+$/, '') || 'Marcocano'
  createTournamentPdf(tournament, language).save(name + ' - ' + textFor(language).pdfFilename + '.pdf')
}
