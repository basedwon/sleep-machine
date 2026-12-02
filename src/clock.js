// src/clock.js

// All assets, including three original alarm sounds, are embedded locally.
const SOUNDS = { piano: '@@PIANO_AUDIO@@', chime: '@@CHIME_AUDIO@@', beep: '@@BEEP_AUDIO@@' }
const $ = id => document.getElementById(id)
const KEY = 'offline-clock-v1'
const pad = n => String(n).padStart(2, '0')
const isSound = name => Object.prototype.hasOwnProperty.call(SOUNDS, name)
let storageOK = true
function readState() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {} }
  catch (_) { storageOK = false; return {} }
}
function validSettings(x) {
  return { hour: Number.isInteger(x.hour) && x.hour >= 0 && x.hour < 24 ? x.hour : 7,
    minute: Number.isInteger(x.minute) && x.minute >= 0 && x.minute < 60 ? x.minute : 0,
    sound: isSound(x.sound) ? x.sound : 'piano', repeat: x.repeat !== false,
    volume: Number.isFinite(x.volume) ? Math.max(10, Math.min(100, x.volume)) : 80,
    snoozeMinutes: Number.isInteger(x.snoozeMinutes) ? Math.max(1,Math.min(60,x.snoozeMinutes)) : 5,
    title: typeof x.title === 'string' ? x.title.trim().slice(0,80) || 'Alarm' : 'Alarm' }
}
const stored = readState()
let settings = validSettings(stored.settings || {})
let alarm = stored.alarm && Number.isFinite(stored.alarm.target) && stored.alarm.target > 0 ?
  { ...validSettings(stored.alarm), target: stored.alarm.target, ringing: false } : null
let recent = Array.isArray(stored.recent) ? stored.recent.slice(0,6).filter(x => x && Number.isInteger(x.hour) && x.hour >= 0 && x.hour < 24 && Number.isInteger(x.minute) && x.minute >= 0 && x.minute < 60).map(x => ({hour:x.hour,minute:x.minute})) : []
let scale = Number.isFinite(stored.scale) ? Math.max(.55, Math.min(1.8, stored.scale)) : 1
let blackout = stored.blackout === true
let sleepVolume = Number.isFinite(stored.sleepVolume) ? Math.max(0,Math.min(200,stored.sleepVolume)) : 35
let sleepContext, sleepBuffer, sleepGain, sleepSource, sleepBusy = false
let sleepStartFrame = 0, sleepHeadroom = 1
let ready = false, generation = 0, timer, hideTimer, noticeTimer, fullscreenPending = false
let lastTime = '', lastDate = ''
const alarmAudio = new Audio()
const previewAudio = new Audio()
alarmAudio.preload = previewAudio.preload = 'none'
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({settings, alarm, recent, scale, sleepVolume, blackout})); storageOK = true }
  catch (_) { storageOK = false }
  $('storageWarning').hidden = storageOK
}
function clockString(date) {
  const h = date.getHours()
  return `${h%12 || 12}:${pad(date.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`
}
function settingTime(h,m) { return `${h%12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}` }
const weekdays = ['SUN','MON','TUE','WED','THU','FRI','SAT']
const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC']
// A single consistent set of beveled segments. Proportions are based on
// the supplied clock reference: 56 x 96 units, a 5.1-degree lean, and
// approximately 12-unit strokes with narrow mitred gaps.
const NS = 'http://www.w3.org/2000/svg'
const svgEl = (name,attrs={}) => {
  const n=document.createElementNS(NS,name)
  for(const key in attrs)n.setAttribute(key,attrs[key])
  return n
}
const shapes = {
  a:'5,2 8,0 47,0 51,3 42,12 15,12',
  b:'53,5 56,9 56,40 50,44 44,39 44,14',
  c:'50,48 56,53 56,86 53,91 44,82 44,54',
  d:'15,84 42,84 51,93 47,96 8,96 5,94',
  e:'6,48 12,54 12,82 3,91 0,86 0,53',
  f:'3,5 12,14 12,39 6,44 0,40 0,9',
  g:'7,46 13,40 43,40 49,46 43,52 13,52'
}
const digits = ['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg']
const segment = key => svgEl('polygon',{points:shapes[key],class:'segment'})
// All smaller numerals and letters are filled polygons, rather than thin
// line drawings. The date uses slightly narrower, spaced lettering.
const central = {
  i:'28,14 34,17 34,39 28,44 22,39 22,17',
  l:'28,48 34,54 34,87 28,96 22,87 22,54',
  h:'3,6 13,13 32,39 28,45 21,39',
  j:'53,6 43,13 24,39 28,45 35,39',
  k:'28,49 33,55 13,82 3,90 4,77',
  m:'28,49 23,55 43,82 53,90 52,77'
}
const letters = {
  A:'abcefg', B:'abcdgil', C:'adef', D:'abcdef', E:'adefg', F:'aefg',
  G:'acdefg', H:'bcefg', I:'aild', J:'bcde', K:'efjm', L:'def',
  M:'abcefi', N:'bcefhm', O:'abcdef', P:'abefg', Q:'abcdefm',
  R:'abefgm', S:'acdfg', T:'ail', U:'bcdef', V:'fckm',
  W:'bcefkm', X:'hjkm', Y:'hjl', Z:'adkj'
}
function drawLetter(group,char) {
  if(char==='-') {
    group.append(svgEl('polygon',{points:'12,46 18,40 38,40 44,46 38,52 18,52',fill:'currentColor'}))
    return
  }
  if(char===','||char==='.') {
    group.append(svgEl('polygon',{points:'3,85 13,85 13,94 9,97 3,96',fill:'currentColor'}))
    return
  }
  const pattern=/^[0-9]$/.test(char)?digits[Number(char)]:letters[char]||''
  // Narrow date numeral one has the small top hook of the reference.
  if(char==='1' && group.getAttribute('data-date')==='true') {
    group.append(svgEl('polygon',{points:'25,8 35,0 43,0 43,39 37,45 31,39 31,12 25,14',fill:'currentColor'}))
    group.append(svgEl('polygon',{points:'37,48 43,54 43,87 37,96 31,87 31,54',fill:'currentColor'}))
    return
  }
  if(char==='V'||char==='W') {
    // Split the two legs of V so their join has the same beveled finish.
    if(char==='V') {
      group.append(svgEl('polygon',{points:'3,4 14,13 31,82 27,95 20,88 1,14',fill:'currentColor'}))
      group.append(svgEl('polygon',{points:'45,4 55,13 37,88 30,95 27,82',fill:'currentColor'}))
    } else group.append(svgEl('polygon',{points:'0,8 12,15 12,79 19,88 28,54 37,88 44,79 44,15 56,8 56,86 43,96 35,92 28,72 21,92 13,96 0,86',fill:'currentColor'}))
    return
  }
  for(const key of pattern) {
    const points=shapes[key]||central[key]
    if(points)group.append(svgEl('polygon',{points,fill:'currentColor'}))
  }
}
function renderDate(text) {
  const svg=$('date')
  svg.replaceChildren()
  let x=10
  for(const c of text) {
    if(c===' ') {x+=51;continue}
    const g=svgEl('g',{transform:`translate(${x} 0) skewX(-5.1) scale(1.02 1)`,'data-date':'true',stroke:'currentColor','stroke-width':1.4,'stroke-linejoin':'bevel'})
    drawLetter(g,c);svg.append(g)
    x+=c===','?25:c==='1'?72:81
  }
  svg.setAttribute('viewBox',`0 0 ${x-18} 98`)
  svg.setAttribute('aria-label',text)
}
let glyphs=[], layoutKey=''
function renderClock(now) {
  const h=now.getHours(),hm=String(h%12||12)
  const text=`${hm}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  const meridiem=h<12?'AM':'PM'
  const key=String(text.length)
  const svg=$('clock')
  if(layoutKey!==key) {
    svg.replaceChildren();glyphs=[];let x=9
    for(const c of text) {
      if(c===':') {
        const g=svgEl('g',{transform:`translate(${x} 0) skewX(-5.1)`})
        g.append(svgEl('rect',{x:1,y:23,width:13,height:13,class:'colon'}),svgEl('rect',{x:1,y:58,width:13,height:13,class:'colon'}))
        svg.append(g);x+=30.5
      } else {
        const g=svgEl('g',{transform:`translate(${x} 0) skewX(-5.1)`})
        const parts=Object.keys(shapes).map(segment)
        g.append(...parts);svg.append(g);glyphs.push(parts);x+=71.5
      }
    }
    svg.append(svgEl('g',{id:'meridiem',transform:`translate(${x+5} 49) scale(.48)`}))
    x+=71
    svg.setAttribute('viewBox',`0 0 ${x} 98`)
    layoutKey=key;lastTime=''
  }
  if(lastTime!==text+meridiem) {
    let i=0
    for(const c of text)if(c!==':') {
      const on=digits[Number(c)]
      glyphs[i++].forEach((p,j)=>p.classList.toggle('on',on.includes('abcdefg'[j])))
    }
    const am=$('meridiem')
    if(am.getAttribute('data-label')!==meridiem) {
      am.replaceChildren()
      for(let i=0;i<2;i++) {
        const g=svgEl('g',{transform:`translate(${i*73} 0) skewX(-5.1)`})
        drawLetter(g,meridiem[i]);am.append(g)
      }
      am.setAttribute('data-label',meridiem)
    }
    svg.setAttribute('aria-label',`${text} ${meridiem}`);lastTime=text+meridiem
  }
  const date=`${weekdays[now.getDay()]} - ${months[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`
  if(date!==lastDate){renderDate(date);lastDate=date}
}
function nextOccurrence(h,m,now=new Date()) {
  const next = new Date(now)
  next.setHours(h,m,0,0)
  if(next.getTime()<=now.getTime()) { next.setDate(next.getDate()+1); next.setHours(h,m,0,0) }
  return next.getTime()
}
function dateLabel(target,now=new Date()) {
  const day=new Date(target)
  if(day.toDateString()===now.toDateString())return 'Today'
  const tomorrow=new Date(now);tomorrow.setDate(tomorrow.getDate()+1)
  if(day.toDateString()===tomorrow.toDateString())return 'Tomorrow'
  return `${weekdays[day.getDay()]}, ${months[day.getMonth()]} ${day.getDate()}`
}
function countdown(ms) {
  const s=Math.max(0,Math.ceil(ms/1000)),days=Math.floor(s/86400)
  return `${days ? days+'d ' : ''}${pad(Math.floor(s/3600)%24)}:${pad(Math.floor(s/60)%60)}:${pad(s%60)}`
}
function renderAlarm(now=new Date()) {
  updateSleepGain()
  const control=$('setAlarm')
  control.classList.toggle('active',!!alarm)
  control.title=alarm?(alarm.ringing?'Alarm ringing':'Alarm set · '+clockString(new Date(alarm.target))):'Set alarm'
  control.setAttribute('aria-label',alarm?(alarm.ringing?'Alarm ringing, show controls':'Edit alarm set for '+clockString(new Date(alarm.target))):'Set alarm')
  $('alarmCard').hidden=!alarm
  if(!alarm)return
  $('alarmCard').classList.toggle('ringing',alarm.ringing)
  $('alarmLabel').textContent=alarm.title
  $('alarmTime').textContent=clockString(new Date(alarm.target))
  $('editAlarm').hidden=alarm.ringing
  $('snooze').hidden=!alarm.ringing
  $('snooze').textContent=`Snooze ${alarm.snoozeMinutes} min`
  $('enableSound').hidden=ready
  $('soundNote').hidden=ready
  $('soundNote').textContent=alarm.ringing ? 'If sound is blocked, click Enable sound to play it.' : 'Click Enable sound after reopening the file. Keep the computer awake and this tab open.'
  $('remainingLabel').textContent=alarm.ringing?'Alarm ringing':`${dateLabel(alarm.target,now)} · Time remaining`
  $('remaining').textContent=alarm.ringing?'00:00:00':countdown(alarm.target-now.getTime())
  $('stopAlarm').textContent=alarm.ringing?'Stop':'Stop Alarm'
}
function refreshAlarmCountdown(now) {
  if(!alarm || alarm.ringing)return
  $('remaining').textContent=countdown(alarm.target-now.getTime())
  const label=`${dateLabel(alarm.target,now)} · Time remaining`
  if($('remainingLabel').textContent!==label)$('remainingLabel').textContent=label
}
function stopAudio() {
  generation++; alarmAudio.pause();alarmAudio.loop=false;alarmAudio.muted=false
  try {alarmAudio.currentTime=0}catch(_){}
}
function stopPreview() {
  previewAudio.pause();try{previewAudio.currentTime=0}catch(_){}
  $('testLabel').textContent='Test';$('testStatus').textContent=''
}
function prepareAudio() {
  if(!alarm)return
  if(alarm.ringing){playAlarm();return}
  const token=++generation
  alarmAudio.pause(); alarmAudio.src=SOUNDS[alarm.sound]; alarmAudio.loop=false
  alarmAudio.volume=alarm.volume/100;alarmAudio.muted=true
  // Brief muted playback initiated by a user gesture, then pause until due.
  alarmAudio.play().then(()=>{
    if(token!==generation)return
    alarmAudio.pause();alarmAudio.currentTime=0;alarmAudio.muted=false;ready=true;renderAlarm()
  }).catch(()=>{
    if(token!==generation)return
    alarmAudio.muted=false;ready=false;renderAlarm()
  })
}
function playAlarm() {
  if(!alarm)return
  const token=++generation
  alarmAudio.pause();alarmAudio.muted=false;alarmAudio.src=SOUNDS[alarm.sound]
  alarmAudio.volume=alarm.volume/100;alarmAudio.loop=alarm.repeat
  alarmAudio.play().then(()=>{if(token===generation){ready=true;renderAlarm()}}).catch(()=>{if(token===generation){ready=false;renderAlarm()}})
}
function ring() {
  if(!alarm || alarm.ringing)return
  alarm.ringing=true;closeSleepPanel();stopPreview();if($('alarmDialog').open)$('alarmDialog').close()
  ready=false;renderAlarm();save();wakeControls();playAlarm()
  $('announcer').textContent=`Alarm: ${alarm.title}`
}
function tick() {
  clearTimeout(timer)
  const now=new Date()
  if(!blackout)renderClock(now)
  if(alarm&&!alarm.ringing&&now.getTime()>=alarm.target)ring()
  else refreshAlarmCountdown(now)
  if($('alarmDialog').open)updateNext()
  timer=setTimeout(tick,1000-(Date.now()%1000)+10)
}
function stopAlarm() {
  stopAudio();ready=false;alarm=null;save();renderAlarm();wakeControls()
  $('announcer').textContent='Alarm stopped';$('setAlarm').focus()
}
function snoozeAlarm() {
  if(!alarm)return
  const minutes=alarm.snoozeMinutes
  stopAudio();alarm.target=Date.now()+minutes*60000;alarm.ringing=false;save();renderAlarm();prepareAudio();tick();wakeControls()
  $('announcer').textContent=`Snoozed for ${minutes} minute${minutes===1?'':'s'}`
}
function updateNext() {
  const h=Number($('hour').value),m=Number($('minute').value),now=new Date(),target=nextOccurrence(h,m,now)
  const label=`${dateLabel(target,now)} at ${settingTime(new Date(target).getHours(),new Date(target).getMinutes())} · in ${countdown(target-now)}`
  if($('nextAlarm').textContent!==label)$('nextAlarm').textContent=label
}
function updateRecent() {
  $('recent').replaceChildren();$('recentField').hidden=!recent.length
  for(const r of recent) {
    const b=document.createElement('button');b.type='button';b.textContent=settingTime(r.hour,r.minute)
    b.addEventListener('click',()=>{$('hour').value=String(r.hour);$('minute').value=String(r.minute);updateNext()});$('recent').append(b)
  }
}
function openDialog() {
  if(alarm?.ringing){wakeControls();$('stopAlarm').focus();return}
  closeSleepPanel()
  const s=alarm ? {...alarm,hour:new Date(alarm.target).getHours(),minute:new Date(alarm.target).getMinutes()} : settings
  $('dialogTitle').textContent=alarm?'Edit Alarm':'Set Alarm'
  $('hour').value=String(s.hour);$('minute').value=String(s.minute);$('sound').value=s.sound
  $('repeat').checked=s.repeat;$('alarmTitle').value=s.title;$('volume').value=String(s.volume)
  $('snoozeMinutes').value=String(s.snoozeMinutes)
  $('volumeValue').textContent=s.volume+'%';updateRecent();updateNext();wakeControls()
  $('alarmDialog').showModal();$('hour').focus()
}
function previewSound() {
  if(!previewAudio.paused){stopPreview();return}
  $('testStatus').textContent='';previewAudio.src=SOUNDS[$('sound').value];previewAudio.volume=Number($('volume').value)/100;previewAudio.loop=false
  previewAudio.play().then(()=>{$('testLabel').textContent='Stop test'}).catch(()=>{$('testStatus').textContent='Audio unavailable. Check browser sound settings.'})
}
function updateDisplay() {
  document.documentElement.style.setProperty('--scale',scale)
  $('smaller').disabled=scale<=.55;$('larger').disabled=scale>=1.8
  if(!blackout)renderClock(new Date())
  renderAlarm()
}
function resizeClock(delta) {scale=Math.max(.55,Math.min(1.8,Math.round((scale+delta)*100)/100));updateDisplay();save();wakeControls()}
function applyBlackout() {
  const root = document.documentElement
  root.classList.toggle('blackout', blackout)
  const button = $('blackout')
  button.setAttribute('aria-pressed', String(blackout))
  const label = blackout ? 'Show clock' : 'Hide clock'
  button.title = label + ' (B)'
  button.setAttribute('aria-label', label)
  $('blackoutSlash').setAttribute(
    'visibility', blackout ? 'visible' : 'hidden'
  )
  if(!blackout)renderClock(new Date())
}
function toggleBlackout() {
  blackout = !blackout
  applyBlackout()
  save()
  wakeControls()
}
function wakeControls() {
  document.documentElement.classList.remove('idle');clearTimeout(hideTimer)
  if((isFullscreen()||blackout)&&!$('alarmDialog').open&&!alarm?.ringing&&$('sleepPanel').hidden)hideTimer=setTimeout(()=>document.documentElement.classList.add('idle'),2300)
}
function isFullscreen() {
  return !!document.fullscreenElement||document.documentElement.classList.contains('immersive')
}
function syncFullscreen() {
  const full=isFullscreen()
  $('fullscreen').setAttribute('aria-label',full?'Exit fullscreen':'Enter fullscreen')
  $('fullscreen').title=full?'Exit fullscreen (F)':'Fullscreen (F)'
  $('fullscreenIcon').firstElementChild.setAttribute('d',full?'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6':'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6')
  wakeControls()
}
function showFullscreenNotice(message) {
  const el=$('fullscreenNotice')
  el.textContent=message;el.hidden=false
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{el.hidden=true},5500)
}
async function toggleFullscreen() {
  if(fullscreenPending)return
  closeSleepPanel()
  const root=document.documentElement
  fullscreenPending=true
  try {
    if(root.classList.contains('immersive')) {
      root.classList.remove('immersive');$('fullscreenNotice').hidden=true
    } else if(document.fullscreenElement)await document.exitFullscreen()
    else {
      try {
        if(document.fullscreenEnabled===false||!root.requestFullscreen)throw Error('Fullscreen unavailable')
        await root.requestFullscreen()
        if(!document.fullscreenElement)throw Error('Fullscreen not entered')
      }catch(_) {
        root.classList.add('immersive')
        showFullscreenNotice('Browser fullscreen is unavailable here. Clock-only mode is on. Open the HTML file directly or use F11 for browser fullscreen.')
      }
    }
  }catch(_) {showFullscreenNotice('Use your browser fullscreen control to leave fullscreen.')}
  finally {fullscreenPending=false;syncFullscreen()}
}
for(let h=0;h<24;h++)$('hour').add(new Option(`${h%12||12} ${h<12?'AM':'PM'}`,String(h)))
for(let m=0;m<60;m++)$('minute').add(new Option(pad(m),String(m)))
for(const b of document.querySelectorAll('[data-step]'))b.addEventListener('click',()=>{
  const field=$(b.dataset.step),max=b.dataset.step==='hour'?24:60
  field.value=String((Number(field.value)+Number(b.dataset.delta)+max)%max);updateNext()
})
$('hour').addEventListener('change',updateNext);$('minute').addEventListener('change',updateNext)
$('volume').addEventListener('input',()=>{const v=Number($('volume').value);$('volumeValue').textContent=v+'%';previewAudio.volume=v/100})
$('sound').addEventListener('change',stopPreview);previewAudio.addEventListener('ended',stopPreview)
$('testSound').addEventListener('click',previewSound)
$('setAlarm').addEventListener('click',openDialog);$('editAlarm').addEventListener('click',openDialog)
$('closeDialog').addEventListener('click',()=>$('alarmDialog').close());$('cancelAlarm').addEventListener('click',()=>$('alarmDialog').close())
const dialog=$('alarmDialog')
dialog.addEventListener('close',()=>{stopPreview();wakeControls()})
// Require both the initial press and release outside the panel. Dragging
// from inside an input to the backdrop must not cancel the editor.
function outsideDialog(event) {
  const r=dialog.getBoundingClientRect()
  return event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)
}
let backdropPress=false
dialog.addEventListener('pointerdown',event=>{backdropPress=outsideDialog(event)})
dialog.addEventListener('click',event=>{
  if(backdropPress&&outsideDialog(event))dialog.close()
  backdropPress=false
})
dialog.addEventListener('pointercancel',()=>{backdropPress=false})
// No form submission: sandboxed previews can disallow HTML forms entirely.
function startAlarm() {
  if(!dialog.open)return
  stopPreview();stopAudio()
  settings=validSettings({hour:Number($('hour').value),minute:Number($('minute').value),sound:$('sound').value,volume:Number($('volume').value),repeat:$('repeat').checked,title:$('alarmTitle').value,snoozeMinutes:Number.parseInt($('snoozeMinutes').value,10)})
  alarm={...settings,target:nextOccurrence(settings.hour,settings.minute),ringing:false}
  recent=[{hour:settings.hour,minute:settings.minute},...recent.filter(x=>x.hour!==settings.hour||x.minute!==settings.minute)].slice(0,6)
  ready=false;dialog.close();renderAlarm();save();prepareAudio();tick();wakeControls()
  $('announcer').textContent=`Alarm set for ${dateLabel(alarm.target).toLowerCase()} at ${settingTime(settings.hour,settings.minute)}`
}
$('startAlarm').addEventListener('click',startAlarm)
$('alarmForm').addEventListener('keydown',event=>{
  if(event.key==='Enter'&&['alarmTitle','snoozeMinutes'].includes(event.target.id)){event.preventDefault();startAlarm()}
})
$('stopAlarm').addEventListener('click',stopAlarm);$('snooze').addEventListener('click',snoozeAlarm);$('enableSound').addEventListener('click',prepareAudio)
$('smaller').addEventListener('click',()=>resizeClock(-.1));$('larger').addEventListener('click',()=>resizeClock(.1))
$('fullscreen').addEventListener('click',toggleFullscreen)
$('blackout').addEventListener('click',toggleBlackout)
// The current document is the downloadable artifact. No second embedded copy.
const downloadUrl = new URL(window.location.href)
downloadUrl.hash = ''
downloadUrl.search = ''
$('download').href = downloadUrl.href
document.addEventListener('fullscreenchange',syncFullscreen)
document.addEventListener('pointermove',()=>{if(isFullscreen()||blackout)wakeControls()},{passive:true})
document.addEventListener('pointerdown',wakeControls,{passive:true})
document.addEventListener('keydown',event=>{
  if($('alarmDialog').open||['INPUT','SELECT','TEXTAREA'].includes(event.target?.tagName)||event.ctrlKey||event.altKey||event.metaKey)return
  wakeControls()
  if(event.key.toLowerCase()==='b'||(event.key==='Escape'&&blackout)){event.preventDefault();toggleBlackout()}
  else if(event.key==='Escape'&&document.documentElement.classList.contains('immersive')){event.preventDefault();toggleFullscreen()}
  else if(event.key.toLowerCase()==='f'){event.preventDefault();toggleFullscreen()}
  else if(event.key==='+'||event.key==='='){event.preventDefault();resizeClock(.1)}
  else if(event.key==='-'){event.preventDefault();resizeClock(-.1)}
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()})
window.addEventListener('pageshow',tick);window.addEventListener('focus',tick)
$('storageWarning').hidden=storageOK

// Decode once. The native audio graph loops the buffer without a JS timer.
// Blend the decoded tail into the head, then loop from the overlap end.
// Correlation compensation avoids a volume swell on this particular recording.
function prepareSleepLoop(buffer, seconds=5) {
  const count=buffer.length
  const overlap=Math.min(Math.round(seconds*buffer.sampleRate),Math.floor(count/3))
  if(overlap<2)throw Error('Sleep recording is too short')
  let headPower=0, tailPower=0, cross=0, peak=0
  for(let c=0;c<buffer.numberOfChannels;c++) {
    const data=buffer.getChannelData(c)
    for(let i=0;i<overlap;i++) {
      const a=data[i], b=data[count-overlap+i]
      headPower+=a*a;tailPower+=b*b;cross+=a*b
    }
  }
  for(let c=0;c<buffer.numberOfChannels;c++) {
    const data=buffer.getChannelData(c)
    for(let i=0;i<overlap;i++) {
      const angle=i/(overlap-1)*Math.PI/2
      const a=Math.sin(angle), b=Math.cos(angle), j=count-overlap+i
      const power=a*a*headPower+b*b*tailPower
      const mix=power+2*a*b*cross
      const compensation=power>0?Math.sqrt(power/Math.max(mix,power*.64)):1
      data[j]=(data[j]*b+data[i]*a)*compensation
    }
    for(let i=overlap;i<count;i++)peak=Math.max(peak,Math.abs(data[i]))
  }
  return {start:overlap,headroom:peak>0?Math.min(1,.95/peak):1}
}
// Native soft limiter: preserve the original waveform through 100%,
// apply extra gain above it, and smoothly cap peaks below full scale.
// Scale the input by 1/2 to stay inside the WaveShaper's [-1,1] domain.
function makeSleepLimiterCurve() {
  const curve=new Float32Array(8193)
  for(let i=0;i<curve.length;i++) {
    const value=4*i/(curve.length-1)-2, magnitude=Math.abs(value)
    const limited=magnitude<=.95?magnitude:.95+.04*Math.tanh((magnitude-.95)/.04)
    curve[i]=Math.sign(value)*limited
  }
  return curve
}
function updateSleepGain() {
  if(!sleepSource||!sleepGain||!sleepContext)return
  const now=sleepContext.currentTime
  const target=sleepVolume/200*sleepHeadroom*(alarm?.ringing ? .15 : 1)
  sleepGain.gain.cancelScheduledValues(now)
  sleepGain.gain.setTargetAtTime(target,now,.06)
}
function sleepMessage(message='') {
  $('sleepStatus').textContent=message;$('sleepStatus').hidden=!message
}
function renderSleep() {
  const playing=!!sleepSource
  $('sleepControl').classList.toggle('active',playing)
  $('sleepControl').title=playing?'Sleep sound playing':'Sleep sound'
  $('sleepPlay').disabled=sleepBusy
  $('sleepPlay').textContent=sleepBusy?'Wait…':playing?'Pause':'Play'
  $('sleepPlay').setAttribute('aria-pressed',String(playing))
  $('sleepVolume').value=String(sleepVolume)
  $('sleepVolumeValue').textContent=sleepVolume+'%'
}
function closeSleepPanel(focus=false) {
  if($('sleepPanel').hidden)return
  $('sleepPanel').hidden=true;$('sleepControl').setAttribute('aria-expanded','false')
  if(focus)$('sleepControl').focus()
  wakeControls()
}
function openSleepPanel() {
  $('sleepPanel').hidden=false
  $('sleepControl').setAttribute('aria-expanded','true')
  renderSleep();wakeControls()
}
async function toggleSleep() {
  if(sleepBusy)return
  sleepBusy=true;renderSleep();sleepMessage()
  try {
    if(sleepSource) {
      const node=sleepSource;sleepSource=null
      const now=sleepContext.currentTime
      sleepGain.gain.cancelScheduledValues(now)
      sleepGain.gain.setTargetAtTime(0,now,.025)
      node.stop(now+.15)
      await new Promise(resolve=>setTimeout(resolve,180))
      node.disconnect();await sleepContext.suspend()
    } else {
      if(!sleepContext) {
        const Context=window.AudioContext||window.webkitAudioContext
        if(!Context)throw Error('Audio playback is unavailable')
        sleepContext=new Context()
        sleepGain=sleepContext.createGain();sleepGain.gain.value=0
        const limiter=sleepContext.createWaveShaper()
        limiter.curve=makeSleepLimiterCurve()
        limiter.oversample='none'
        sleepGain.connect(limiter);limiter.connect(sleepContext.destination)
      }
      await sleepContext.resume()
      if(!sleepBuffer) {
        const bytes=atob($('sleepAsset').textContent.trim())
        const encoded=new Uint8Array(bytes.length)
        for(let i=0;i<bytes.length;i++)encoded[i]=bytes.charCodeAt(i)
        const decoded=await sleepContext.decodeAudioData(encoded.buffer)
        const prepared=prepareSleepLoop(decoded)
        sleepBuffer=decoded;sleepStartFrame=prepared.start;sleepHeadroom=prepared.headroom
      }
      const node=sleepContext.createBufferSource()
      node.buffer=sleepBuffer;node.loop=true
      node.loopStart=sleepStartFrame/sleepBuffer.sampleRate
      node.loopEnd=sleepBuffer.length/sleepBuffer.sampleRate
      node.connect(sleepGain);sleepGain.gain.value=0
      node.start(0,node.loopStart);sleepSource=node;updateSleepGain()
    }
  } catch(error) {
    if(sleepSource){try{sleepSource.stop();sleepSource.disconnect()}catch(_){};sleepSource=null}
    if(sleepContext?.state==='running')await sleepContext.suspend().catch(()=>{})
    sleepMessage('Unable to play sleep sound. Try Play again or check browser audio settings.')
  } finally {sleepBusy=false;renderSleep();wakeControls()}
}
$('sleepControl').addEventListener('click',()=>{
  if($('sleepPanel').hidden)openSleepPanel()
  else closeSleepPanel()
})
$('sleepPlay').addEventListener('click',toggleSleep)
$('sleepVolume').addEventListener('input',()=>{
  sleepVolume=Number($('sleepVolume').value)
  $('sleepVolumeValue').textContent=sleepVolume+'%'
  updateSleepGain();save()
})
document.addEventListener('pointerdown',event=>{
  if(!$('sleepPanel').hidden&&!event.target.closest('#sleepPanel,#sleepControl'))closeSleepPanel()
})
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('sleepPanel').hidden) {
    event.preventDefault();event.stopImmediatePropagation();closeSleepPanel(true)
  }
},true)
renderSleep()

applyBlackout();updateDisplay();tick();wakeControls()
