import { translateMarkup } from './i18n.js'

const dismissalKey = 'aricano:v1:install-dismissed'
const standalone = matchMedia('(display-mode: standalone)')
const prompt = document.querySelector('#install-prompt').content.firstElementChild.cloneNode(true)
const card = prompt.querySelector('.install-card')
const shortcut = prompt.querySelector('.install-shortcut')
const help = document.querySelector('#install-help')
const installButtons = prompt.querySelectorAll('[data-install]')
let copy
let browserPrompt
let installed = false
let dismissed = false

try {
  dismissed = localStorage.getItem(dismissalKey) === '1'
} catch {
  // The prompt remains available when browser storage is disabled.
}

function updatePrompt() {
  prompt.hidden = installed || standalone.matches || navigator.standalone === true
  card.hidden = dismissed
  shortcut.hidden = !dismissed
  if (prompt.hidden && prompt.contains(document.activeElement)) {
    document.querySelector('main').focus({ preventScroll: true })
  }
}

export function translateInstallPrompt(messages) {
  copy = messages
  translateMarkup(prompt, copy)
}

export function mountInstallPrompt(before) {
  before.before(prompt)
  updatePrompt()
}

function dismissCard() {
  dismissed = true
  try {
    localStorage.setItem(dismissalKey, '1')
  } catch {
    // Dismissal still applies to the current page.
  }
  updatePrompt()
}

function markInstalled() {
  browserPrompt = undefined
  installed = true
  dismissCard()
}

function showInstructions() {
  const agent = navigator.userAgent
  const iOS = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)
  const macSafari = /Macintosh/.test(agent) && /Safari\//.test(agent) && !/Chrome\/|Chromium\/|Edg\//.test(agent)
  let steps
  if (iOS) {
    steps = copy.installIos
  } else if (/Android/.test(agent)) {
    steps = /Firefox\//.test(agent) ? copy.installFirefox : copy.installAndroid
  } else if (macSafari) {
    steps = copy.installSafari
  } else {
    steps = copy.installDesktop
  }
  help.querySelector('#install-help-title').textContent = !iOS && macSafari
    ? copy.installDockTitle : copy.installTitle
  help.querySelector('#install-steps').innerHTML = steps
  help.querySelector('#install-storage').hidden = !(iOS || macSafari)
  help.showModal()
}

async function install() {
  const request = browserPrompt
  if (!request) {
    showInstructions()
    return
  }

  browserPrompt = undefined
  installButtons.forEach(button => { button.disabled = true })
  try {
    await request.prompt()
    if ((await request.userChoice).outcome === 'accepted') markInstalled()
  } catch {
    showInstructions()
  } finally {
    installButtons.forEach(button => { button.disabled = false })
  }
}

installButtons.forEach(button => button.addEventListener('click', install))
prompt.querySelector('[data-dismiss]').addEventListener('click', () => {
  dismissCard()
  shortcut.focus()
})
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  browserPrompt = event
})
window.addEventListener('appinstalled', markInstalled)
standalone.addEventListener('change', updatePrompt)
