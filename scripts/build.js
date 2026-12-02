// scripts/build.js

const fs = require('fs')
const path = require('path')
const assert = require('assert')
const crypto = require('crypto')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const audio = name => fs.readFileSync(path.join(root, 'assets', name))
const replace = (text, token, value) => {
  assert.strictEqual(text.split(token).length, 2, 'Missing or duplicate ' + token)
  return text.replace(token, () => value)
}

function build() {
  let script = read('src/clock.js')
  for (const name of ['piano', 'chime', 'beep']) {
    const token = '@@' + name.toUpperCase() + '_AUDIO@@'
    const data = 'data:audio/mpeg;base64,' + audio(name + '.mp3').toString('base64')
    script = replace(script, token, data)
  }
  let html = read('src/index.html')
  html = replace(html, '@@STYLE@@', read('src/clock.css'))
  html = replace(html, '@@SCRIPT@@', script)
  html = replace(html, '@@SLEEP_AUDIO@@', audio('sleep.ogg').toString('base64'))
  assert(!/@@[A-Z_]+@@/.test(html), 'Unresolved build token')
  const dest = path.join(root, 'dist')
  fs.mkdirSync(dest, { recursive: true })
  const file = path.join(dest, 'index.html')
  const temp = file + '.tmp-' + process.pid
  try {
    fs.writeFileSync(temp, html, { flag: 'wx' })
    fs.renameSync(temp, file)
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
  const bytes = fs.readFileSync(file)
  const hash = crypto.createHash('sha256').update(bytes).digest('hex')
  console.log('Built ' + file + ' (' + bytes.length + ' bytes, SHA-256 ' + hash + ')')
}
build()
