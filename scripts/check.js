// scripts/check.js

const assert = require('assert').strict
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const root = path.resolve(__dirname, '..')
const read = name => fs.readFileSync(path.join(root, name), 'utf8')
const html = read('dist/index.html')
const asset = html.match(/id="sleepAsset"[^>]*>([^<]+)<\/script>/)[1]
const script = html.match(/<script>\n([\s\S]+?)<\/script>/)[1]

assert(!/@@[A-Z_]+@@/.test(html))
assert.equal((html.match(/id="sleepAsset"/g) || []).length, 1)
assert.equal((html.match(/id="download"/g) || []).length, 1)
assert(!/<(?:script|link|audio|img)[^>]+(?:src|href)="https?:/i.test(html))
assert(!/\/home\/reals|\/mnt\/c\/Users|C:\\Users/.test(html))
assert(Buffer.from(asset, 'base64').equals(fs.readFileSync(
  path.join(root, 'assets/sleep.ogg')
)))
for (const name of ['piano', 'chime', 'beep']) {
  const pattern = new RegExp(name + ": 'data:audio/mpeg;base64,([^']+)'")
  const bytes = Buffer.from(script.match(pattern)[1], 'base64')
  assert(bytes.equals(fs.readFileSync(path.join(root, 'assets', name + '.mp3'))))
}
assert(html.includes('download="Sleep Machine.html"'))
assert(html.includes('transition:opacity 220ms ease'))
assert(html.includes('.blackout .clock-face'))
assert(html.includes('.blackout .alarm-card:not(.ringing)'))
assert(html.includes('@media(prefers-reduced-motion:reduce)'))

function makeBrowser(url, saved = '{}') {
  const elements = new Map()
  const timers = new Map()
  const events = {}
  const nodes = []
  const targets = []
  let timerId = 0
  let decoded = 0
  let now = new Date(2026, 11, 1, 22, 0, 0).getTime()

  class Element {
    constructor() {
      this.attrs = {}
      this.children = []
      this.events = {}
      this.classes = new Set()
      this.value = ''
      this.hidden = false
      this.open = false
      this.textContent = ''
      this.classList = {
        add: key => this.classes.add(key),
        remove: key => this.classes.delete(key),
        contains: key => this.classes.has(key),
        toggle: (key, on) => {
          if (on === undefined) on = !this.classes.has(key)
          if (on) this.classes.add(key)
          else this.classes.delete(key)
          return on
        }
      }
      this.style = { setProperty() {} }
    }
    setAttribute(key, value) {
      this.attrs[key] = String(value)
      if (key === 'id') elements.set(String(value), this)
    }
    getAttribute(key) {
      return this.attrs[key] || null
    }
    append(...children) {
      this.children.push(...children)
    }
    add(child) {
      this.append(child)
    }
    replaceChildren(...children) {
      this.children = children
    }
    get firstElementChild() {
      return this.children[0]
    }
    addEventListener(key, fn) {
      (this.events[key] ||= []).push(fn)
    }
    emit(key, detail = {}) {
      return Promise.all((this.events[key] || []).map(fn => fn({
        target: this,
        preventDefault() {},
        stopImmediatePropagation() {},
        ...detail
      })))
    }
    focus() {}
    showModal() {
      this.open = true
    }
    close() {
      this.open = false
      this.emit('close')
    }
    getBoundingClientRect() {
      return { left: 10, right: 100, top: 10, bottom: 100 }
    }
    closest() {
      return null
    }
  }

  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    elements.set(m[1], new Element())
  }
  const el = id => {
    assert(elements.has(id), 'Unknown element: ' + id)
    return elements.get(id)
  }
  el('fullscreenIcon').append(new Element())
  el('sleepPanel').hidden = true
  el('sleepAsset').textContent = asset
  const document = {
    documentElement: new Element(),
    getElementById: el,
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    querySelectorAll: () => [],
    addEventListener(key, fn) {
      (events[key] ||= []).push(fn)
    },
    fullscreenEnabled: false,
    hidden: false
  }
  class ClockDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]))
    }
    static now() {
      return now
    }
  }
  class Audio extends Element {
    constructor() {
      super()
      this.paused = true
    }
    play() {
      this.paused = false
      return Promise.resolve()
    }
    pause() {
      this.paused = true
    }
  }
  const audioBuffer = () => {
    const data = [new Float32Array(125000), new Float32Array(125000)]
    for (const channel of data) {
      for (let i = 0; i < channel.length; i++) {
        channel[i] = .4 + .15 * Math.sin(i * .13)
      }
    }
    return {
      length: 125000,
      sampleRate: 1000,
      numberOfChannels: 2,
      getChannelData: i => data[i]
    }
  }
  class AudioContext {
    constructor() {
      this.state = 'suspended'
      this.currentTime = 0
      this.destination = {}
    }
    createGain() {
      return {
        gain: {
          value: 0,
          cancelScheduledValues() {},
          setTargetAtTime: value => targets.push(value)
        },
        connect() {}
      }
    }
    createWaveShaper() {
      return { connect() {} }
    }
    createBufferSource() {
      const node = {
        connect() {},
        disconnect() {},
        start(t, offset) { this.offset = offset },
        stop() { this.stopped = true }
      }
      nodes.push(node)
      return node
    }
    async decodeAudioData(bytes) {
      assert.equal(bytes.byteLength, Buffer.from(asset, 'base64').length)
      decoded++
      return audioBuffer()
    }
    async resume() { this.state = 'running' }
    async suspend() { this.state = 'suspended' }
  }
  const context = vm.createContext({
    document,
    window: { location: { href: url }, AudioContext, addEventListener() {} },
    Date: ClockDate,
    Audio,
    Option: class Option {},
    URL,
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    localStorage: {
      getItem: () => saved,
      setItem: (key, value) => { saved = value }
    },
    setTimeout(fn, ms) {
      const id = ++timerId
      if (ms === 180) Promise.resolve().then(fn)
      else timers.set(id, { fn, ms })
      return id
    },
    clearTimeout: id => timers.delete(id)
  })
  const run = code => vm.runInContext(code, context)
  run(script)
  return {
    el, run, nodes, targets, document, events,
    get saved() { return JSON.parse(saved) },
    get decoded() { return decoded },
    setTime(value) { now = value },
    idle() {
      const t = [...timers.values()].find(x => x.ms === 2300)
      assert(t, 'Idle timer missing')
      t.fn()
    },
    key(key) {
      for (const fn of events.keydown) fn({
        key,
        target: document.documentElement,
        preventDefault() {},
        stopImmediatePropagation() {}
      })
    }
  }
}

async function main() {
  const b = makeBrowser('https://basedwon.github.io/sleep-machine/?x=1#here')
  assert.equal(b.el('download').href,
    'https://basedwon.github.io/sleep-machine/')
  assert.equal(b.el('clock').getAttribute('aria-label'), '10:00:00 PM')
  const root = b.document.documentElement
  await b.el('blackout').emit('click')
  assert(root.classList.contains('blackout'))
  assert.equal(b.saved.blackout, true)
  b.idle()
  assert(root.classList.contains('idle'))
  b.events.pointermove[0]()
  assert(!root.classList.contains('idle'))
  b.key('Escape')
  assert(!root.classList.contains('blackout'))
  await b.el('blackout').emit('click')
  await b.el('sleepControl').emit('click')
  await b.el('sleepPlay').emit('click')
  assert.equal(b.decoded, 1)
  assert.equal(b.nodes[0].loop, true)
  assert.equal(b.nodes[0].loopEnd - b.nodes[0].loopStart, 120)
  b.el('sleepVolume').value = '175'
  await b.el('sleepVolume').emit('input')
  assert.equal(b.saved.sleepVolume, 175)
  const gain = b.targets[b.targets.length - 1]
  await b.el('setAlarm').emit('click')
  assert(b.el('alarmDialog').open)
  b.el('hour').value = '22'
  b.el('minute').value = '1'
  b.el('snoozeMinutes').value = '5'
  await b.el('startAlarm').emit('click')
  assert(!b.el('alarmDialog').open)
  assert(!b.el('alarmCard').hidden)
  assert(b.el('setAlarm').classList.contains('active'))
  b.setTime(b.saved.alarm.target)
  b.run('tick()')
  assert.equal(b.saved.alarm.ringing, true)
  assert(b.el('alarmCard').classList.contains('ringing'))
  assert(Math.abs(b.targets[b.targets.length - 1] - gain * .15) < 1e-6)
  await b.el('snooze').emit('click')
  assert.equal(b.saved.alarm.ringing, false)
  assert(Math.abs(b.targets[b.targets.length - 1] - gain) < 1e-6)
  b.idle()
  await b.el('stopAlarm').emit('click')
  assert.equal(b.saved.alarm, null)
  b.key('b')
  assert(!root.classList.contains('blackout'))
  await b.el('fullscreen').emit('click')
  assert(root.classList.contains('immersive'))
  b.idle()
  await b.el('fullscreen').emit('click')
  assert(!root.classList.contains('immersive'))
  await b.el('sleepPlay').emit('click')
  assert(b.nodes[0].stopped)
  await b.el('sleepPlay').emit('click')
  assert.equal(b.decoded, 1)
  const local = makeBrowser('file:///tmp/Sleep%20Machine.html',
    JSON.stringify({ sleepVolume: 175, blackout: true }))
  assert.equal(local.el('download').href, 'file:///tmp/Sleep%20Machine.html')
  assert(local.document.documentElement.classList.contains('blackout'))
  assert.equal(local.el('sleepVolume').value, '175')
  const curve = b.run('makeSleepLimiterCurve()')
  assert(Math.max(...curve) < 1 && Math.min(...curve) > -1)
  console.log('PASS: embedded asset identity, no external runtime URLs, self-download URL, blackout persistence, idle controls, alarm through blackout, snooze, boost, loop and fullscreen fallback')
}
main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
