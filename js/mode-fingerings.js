// Fingerings mode: a note appears, you answer with its fingering. Three ways to
// answer: press Space ('self'), just hold the right valves ('auto'), or keep up
// with a metronome where a new note arrives every few beats ('timed').
(() => {
  'use strict';
  const { S, store, save, $ } = TP;

  const svg = $('fStaff');
  const feedback = $('fFeedback');
  const noteName = $('fNoteName');
  const ALPHA = 0.35; // weight of the latest answer in the "recent accuracy" average
  const KEYS = Object.keys(TP.MAJOR_FIFTHS).sort((a, b) => TP.MAJOR_FIFTHS[a] - TP.MAJOR_FIFTHS[b]);

  // Notes in your range — in a key, only that key's notes.
  function range() {
    const all = TP.ALL_MIDI.filter(m => m >= S.low && m <= S.high);
    if (S.fKey === 'all') return all;
    const letters = TP.majorLetters(S.fKey);
    const inKey = all.filter(m => letters[m % 12]);
    return inKey.length ? inKey : all;
  }
  // Reading in another clef. Brass band parts are in treble clef and transposed: a B♭
  // bass reads two octaves and a tone above how it sounds, an E♭ bass an octave and a
  // sixth, a euphonium or tenor trombone a ninth. Tenor clef is at concert pitch.
  const BAND = { 'tuba-bb4': 26, 'tuba-bb3': 26, 'tuba-eb4': 21, euph4: 14, trombone: 14 };
  const TENOR = { euph4: true, trombone: true };
  function reading() {
    const id = TP.inst().id;
    if (S.fRead === 'band' && BAND[id]) return { clef: 'treble', up: BAND[id] };
    if (S.fRead === 'tenor' && TENOR[id]) return { clef: 'tenor', up: 0 };
    return { clef: TP.inst().clef, up: 0 };
  }
  // The key as written: a transposed part moves its key signature too (B♭ bass: +2 sharps).
  function writtenKey() {
    if (S.fKey === 'all') return null;
    let df = ((reading().up * 7) % 12 + 12) % 12;
    if (df > 6) df -= 12;
    const f = TP.MAJOR_FIFTHS[S.fKey] + df;
    return Object.keys(TP.MAJOR_FIFTHS).find(k => TP.MAJOR_FIFTHS[k] === f) || S.fKey;
  }
  const fifths = () => (S.fKey === 'all' ? 0 : TP.MAJOR_FIFTHS[writtenKey()]);
  // The note as you read it (written), but graded and played by what it sounds (midi).
  function spellNote(midi) {
    const w = midi + reading().up;
    let n;
    if (S.fKey === 'all') n = TP.spell(w, S.spelling);
    else {
      const letter = TP.majorLetters(writtenKey())[w % 12];
      n = letter ? TP.spellAs(w, letter) : TP.spell(w, S.spelling);
    }
    return { ...n, midi };
  }

  function record(midi, ok, ms) {
    TP.activity();
    TP.markDone('notes');
    const s = store.notes[midi] || { seen: 0, correct: 0, ema: 0.5, ms: 0 };
    s.seen++;
    if (ok) s.correct++;
    s.ema = s.ema * (1 - ALPHA) + (ok ? 1 : 0) * ALPHA;
    s.ms = s.seen === 1 ? ms : s.ms * 0.7 + ms * 0.3;
    s.last = Date.now();
    store.notes[midi] = s;
    TP.saveSoon();
  }

  // Weak and slow notes come up more often, and so do notes you haven't seen for a
  // while (a few days away counts like a little weakness), so nothing goes stale.
  const DAY = 86400000;
  function pickMidi(prev) {
    let pool = range();
    if (pool.length > 1) pool = pool.filter(m => m !== prev);
    const weights = pool.map(m => {
      const s = store.notes[m];
      if (!s || s.seen < 2) return 4;
      const away = s.last ? (Date.now() - s.last) / DAY : 7;
      return 1 + 6 * (1 - s.ema) + Math.min(s.ms / 4000, 1) + Math.min(2.5, away / 3);
    });
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  const session = { tries: 0, correct: 0, ms: 0, streak: 0, best: 0 };
  function renderScore() {
    $('streak').textContent = session.streak;
    $('bestStreak').textContent = session.best;
    $('sessionAcc').textContent = session.tries ? `${session.correct}/${session.tries}` : '–';
    $('avgTime').textContent = session.correct ? (session.ms / session.correct / 1000).toFixed(1) + 's' : '–';
    $('sessionAcc').parentElement.classList.toggle('empty', !session.tries);
    $('avgTime').parentElement.classList.toggle('empty', !session.correct);
  }
  function tally(ok, ms) {
    session.tries++;
    if (ok) {
      session.correct++;
      session.ms += ms;
      session.streak++;
      session.best = Math.max(session.best, session.streak);
    } else {
      session.streak = 0;
    }
    renderScore();
  }

  const grid = $('noteGrid');
  const gridFold = grid && grid.closest ? grid.closest('details') : null;
  let gridBuilt = false, gridDirty = true;
  function fillCell(cell, m) {
    const s = store.notes[m];
    let cls = 'cell', pct = '–';
    if (s) {
      pct = Math.round(s.ema * 100) + '%';
      cls += s.ema >= 0.85 ? ' strong' : s.ema >= 0.6 ? ' ok' : ' weak';
      cell.title = `${s.correct}/${s.seen} correct overall · ~${(s.ms / 1000).toFixed(1)}s`;
    } else {
      cell.title = 'Not practiced yet';
    }
    cell.className = cls;
    cell.dataset.midi = m;
    cell.innerHTML = `<b>${TP.label(spellNote(m))}</b><span>${pct}</span>`;
  }
  function renderGrid(midiOnly = null) {
    if (!grid) return;
    if (gridFold && !gridFold.open) { gridDirty = true; return; }
    if (midiOnly !== null && gridBuilt && !gridDirty) {
      const cell = grid.querySelector(`.cell[data-midi="${midiOnly}"]`);
      if (cell) { fillCell(cell, midiOnly); return; }
    }
    grid.textContent = '';
    const frag = document.createDocumentFragment();
    for (const m of range()) {
      const cell = document.createElement('div');
      fillCell(cell, m);
      frag.appendChild(cell);
    }
    grid.appendChild(frag);
    gridBuilt = true;
    gridDirty = false;
  }
  if (gridFold) gridFold.addEventListener('toggle', () => { if (gridFold.open && gridDirty) renderGrid(); });

  // Ear training hides the note until it's been answered.
  const hidden = state => S.fEar && !state && q;
  function draw(state) {
    const f = fifths();
    const width = f ? 270 : 240, x = f ? 180 : 150;
    const items = q && !hidden(state) ? [{ note: q, x, cls: state, acc: TP.shownAccidentals([q], f)[0] }] : [];
    const rd = reading(), was = TP.useClef(rd.clef);
    TP.drawStaff(svg, width, items, TP.stepRange(S.low + rd.up, S.high + rd.up), { fifths: f });
    if (hidden(state)) svg.appendChild(TP.el('text', { x, y: TP.yOf(4) + 12, 'font-size': 36, 'text-anchor': 'middle', class: 'ear-q' }, '?'));
    TP.useClef(was);
    svg.setAttribute('aria-label', !q ? 'Staff' : hidden(state) ? 'A hidden note: listen to it' : `Note: ${TP.label(q)}`);
  }
  // Update note grading class & mark in place without tearing down the staff SVG.
  function setNoteState(state) {
    const g = svg.querySelector('g.note');
    if (S.fEar || !g || !q) { draw(state); return; }
    g.setAttribute('class', 'note' + (state ? ' ' + state : ''));
    const old = g.querySelector('.state-mark');
    if (old) old.remove();
    if (state === 'wrong') {
      const rd = reading(), was = TP.useClef(rd.clef);
      const x = fifths() ? 180 : 150;
      const y = TP.yOf(TP.stepOf(q));
      const markY = Math.min(y - 13, TP.yOf(10));
      TP.useClef(was);
      g.appendChild(TP.el('text', { x, y: markY, 'font-size': 13, 'text-anchor': 'middle', class: 'state-mark' }, '×'));
    }
  }
  // The note's name, unless that would give the answer away.
  const nameText = () => (S.showName && !S.fEar ? TP.label(q) : ' ');
  function say(text, cls = '') {
    feedback.className = 'feedback' + (cls ? ' ' + cls : '');
    feedback.textContent = text || ' ';
  }

  // ---------- self-paced and auto ----------
  // Flow: 'asking' -> (correct) 'done' -> next, or (wrong) 'reviewing' -> Space or finger -> next
  let q = null, phase = 'asking', shownAt = 0, timer = 0, autoTimer = 0, reviewTimer = 0, active = false, hadValves = false;

  function next() {
    clearTimeout(timer);
    clearTimeout(autoTimer);
    clearTimeout(reviewTimer);
    TP.setValvesLocking(false);
    TP.setOpenCue('');
    phase = 'asking';
    TP.resetValves();
    q = spellNote(pickMidi(q && q.midi));
    draw();
    noteName.textContent = nameText();
    say(S.fEar ? (usingMic() ? 'Listen, then play it back.' : 'Listen, then finger the note you heard. H plays it again.') : '');
    shownAt = performance.now();
    shownHeard = TP.mic.active ? TP.heardTime() + (S.fEar ? 1.3 : 0) : 0;
    if (S.autoplay || S.fEar) TP.playSolo(q.midi);
    const curF = TP.fingering();
    hadValves = curF !== '';
    if (S.fMode === 'auto' && !usingMic()) {
      const isOpen = TP.checkFingering(q.midi, '').ok;
      if (curF !== '' && TP.checkFingering(q.midi, curF).ok) checkAuto(curF, 420);
      else if (isOpen) TP.setOpenCue(hadValves ? 'Open — release valves or Space' : 'Open — press Space');
    }
  }

  const usingMic = () => S.input === 'mic';

  function submit() {
    if (S.fMode === 'timed') { timed ? stopTimed() : startTimed(); return; }
    if (phase === 'done' || phase === 'reviewing') { next(); return; }
    if (phase !== 'asking') return;
    clearTimeout(autoTimer);
    TP.setValvesLocking(false);
    if (usingMic()) { grade(false, null); return; }   // Space with the mic = show me the answer
    const ans = TP.fingering();
    grade(TP.checkFingering(q.midi, ans).ok, ans);
  }

  // ans: the fingering played, or null when the answer came from the mic.
  function grade(ok, ans) {
    clearTimeout(autoTimer);
    clearTimeout(reviewTimer);
    TP.setValvesLocking(false);
    TP.setOpenCue('');
    const { valid, shown } = TP.checkFingering(q.midi, '');
    const ms = performance.now() - shownAt;
    record(q.midi, ok, ms);
    tally(ok, ms);
    noteName.textContent = TP.label(q);
    // With the mic, you just heard yourself — no need for the app to play it too.
    if (S.sound && !usingMic()) TP.playSolo(q.midi);

    if (ok) {
      if (ans === null) {
        say(`✓ ${TP.label(q)} — ${shown.map(TP.fmtFingering).join(' or ')}`, 'good');
      } else {
        const others = valid.filter(f => f !== ans).map(TP.fmtFingering);
        say(`✓ ${TP.fmtFingering(ans)}` + (others.length ? ` (also: ${others.join(', ')})` : ''), 'good');
      }
      setNoteState('correct');
      phase = 'done';
      timer = setTimeout(next, S.fMode === 'auto' || ans === null ? 380 : 650);
    } else {
      const played = ans === null ? '' : `You played ${TP.fmtFingering(ans)} — `;
      say(`✗ ${played}${TP.label(q)} is ${shown.map(TP.fmtFingering).join(' or ')}. Press Space or finger the answer.`, 'bad');
      setNoteState('wrong');
      if (ans === null) TP.playSolo(q.midi);  // hear how it should sound
      TP.markAnswer(valid[0], true);
      phase = 'reviewing';
    }
    TP.clearLatched();
    renderGrid(q.midi);
  }

  // Mic: the note counts once it's been sounding steadily for a moment
  // (and it started after this note appeared, not left over from the last one).
  let shownHeard = 0;
  TP.mic.on(r => {
    if (!active || !usingMic() || S.fMode === 'timed' || phase !== 'asking' || !q) return;
    if (TP.mic.matches(r.midi, q.midi) && r.held >= 0.2 && r.t - r.held >= shownHeard - 0.05) grade(true, null);
  });

  // Auto: accept as soon as the right valves are held (briefly, so passing
  // through a combination on the way to another doesn't count). Open notes
  // also accept on valve release if you came from a pressed fingering.
  function checkAuto(f, delay = 120) {
    clearTimeout(autoTimer);
    TP.setValvesLocking(false);
    if (!active || S.fMode !== 'auto' || usingMic() || phase !== 'asking' || !q) return;
    if (f === '') {
      if (!TP.checkFingering(q.midi, '').ok) return;
      if (!hadValves) { TP.setOpenCue('Open — press Space'); return; }
      TP.setOpenCue('Open — holding…');
      autoTimer = setTimeout(() => {
        if (phase === 'asking' && TP.fingering() === '') submit();
      }, 180);
      return;
    }
    if (!TP.checkFingering(q.midi, f).ok) return;
    TP.setValvesLocking(true);
    autoTimer = setTimeout(() => {
      if (phase === 'asking' && TP.fingering() === f) { TP.setValvesLocking(false); submit(); }
    }, delay);
  }
  TP.onValves(f => {
    if (!active || usingMic() || S.fMode === 'timed' || !q) return;
    if (phase === 'reviewing') {
      clearTimeout(reviewTimer);
      TP.setValvesLocking(false);
      if (f !== '' && TP.checkFingering(q.midi, f).ok) {
        TP.setValvesLocking(true);
        reviewTimer = setTimeout(() => {
          if (phase === 'reviewing' && TP.fingering() === f) { TP.setValvesLocking(false); TP.markAnswer(''); next(); }
        }, 160);
      }
      return;
    }
    if (phase !== 'asking') return;
    if (f !== '') hadValves = true;
    if (S.fMode === 'auto') checkAuto(f);
  });

  // ---------- timed ----------
  let timed = null, flashTimer = 0;
  const beatsDots = $('fBeatsDots');
  const stageMain = $('panel-fingerings') ? $('panel-fingerings').querySelector('.stage-main') : null;
  function renderBeatDots(activeIdx = -1, countIn = false) {
    if (!beatsDots) return;
    const n = countIn ? 4 : S.fBeats;
    if (beatsDots.children.length !== n) {
      beatsDots.innerHTML = '<span class="dot"></span>'.repeat(n);
    }
    [...beatsDots.children].forEach((d, i) => {
      d.classList.toggle('first', i === 0);
      d.classList.toggle('on', i === activeIdx);
    });
  }
  function flashStage(ok) {
    if (!stageMain) return;
    clearTimeout(flashTimer);
    stageMain.classList.remove('flash-good', 'flash-bad');
    void stageMain.offsetWidth;
    stageMain.classList.add(ok ? 'flash-good' : 'flash-bad');
    flashTimer = setTimeout(() => stageMain.classList.remove('flash-good', 'flash-bad'), 260);
  }

  async function startTimed() {
    stopTimed();
    const ctx = TP.audio();
    TP.logValves();
    const r = TP.makeRun();
    timed = r;
    q = null;
    draw();
    noteName.textContent = ' ';
    TP.setOpenCue('');
    TP.setSubmitLabel('Stop');
    renderBeatDots(-1, true);
    await TP.preload(range());
    if (timed !== r) return;
    const spb = 60 / S.fTempo;
    let nextBeat = ctx.currentTime + 0.3, beat = -4;   // one bar of count-in
    const tick = () => {
      if (timed !== r) return;
      while (nextBeat < ctx.currentTime + 0.25) {
        const t = nextBeat, b = beat;
        const accent = b < 0 ? ((b % 4) + 4) % 4 === 0 : (b % S.fBeats) === 0;
        r.click(t, accent);
        if (b < 0) {
          r.at(t, () => { say(`${b + 5}`, 'count'); renderBeatDots(b + 4, true); });
        } else {
          const sub = b % S.fBeats;
          r.at(t, () => {
            renderBeatDots(sub, false);
            if (sub === 0) showTimedNote(t, spb, r);
          });
        }
        nextBeat += spb;
        beat++;
      }
      if (r.nodes.length > 16) r.nodes.splice(0, r.nodes.length - 16);
      if (r.timers.length > 32) r.timers.splice(0, r.timers.length - 32);
    };
    tick();
    r.interval = setInterval(tick, 25);
  }

  function stopTimed() {
    if (!timed) return;
    timed.stop();
    timed = null;
    renderBeatDots(-1, false);
    TP.setSubmitLabel(S.fMode === 'timed' ? 'Start' : 'Submit');
    if (S.fMode === 'timed') say('Press Space to start.');
  }

  // Show a new timed note on beat 1 and schedule its grade after its full beat span + grace.
  function showTimedNote(t, spb, r) {
    const note = spellNote(pickMidi(q && q.midi));
    q = note;
    shownAt = t;
    draw();
    noteName.textContent = nameText();
    if (S.autoplay || S.fEar) TP.playSolo(note.midi, Math.min(1.3, S.fBeats * spb));
    const dur = S.fBeats * spb;
    const due = t + dur;
    const grace = usingMic() ? 0.1 : Math.min(0.09, TP.graceFor(dur));
    r.at(due + grace, () => {
      if (timed !== r) return;
      let ok, from;
      if (usingMic()) {
        from = TP.mic.heard(note.midi, t + 0.1, due + 0.1);
        ok = from !== null;
      } else {
        const at = TP.fingeringAt(due + grace);
        ok = TP.checkFingering(note.midi, at.f).ok;
        from = at.t;
      }
      const { shown } = TP.checkFingering(note.midi, '');
      const ms = ok ? Math.max(0, (from - t) * 1000) : dur * 1000;
      record(note.midi, ok, ms);
      tally(ok, ms);
      if (ok) say(`✓ ${TP.label(note)}`, 'good');
      else say(`✗ ${TP.label(note)} is ${shown.map(TP.fmtFingering).join(' or ')}`, 'bad');
      flashStage(ok);
      renderGrid(note.midi);
    });
  }

  // ---------- controls ----------
  const keySel = $('fKey');
  keySel.add(new Option('All notes', 'all'));
  for (const k of KEYS) {
    const f = TP.MAJOR_FIFTHS[k];
    keySel.add(new Option(`${TP.tonicName(k)} major (${f ? Math.abs(f) + (f > 0 ? '♯' : '♭') : 'no sharps/flats'})`, k));
  }
  const setTempo = TP.tempoControl('fTempoOut', 'fSlower', 'fFaster', { min: 30, max: 200, get: () => S.fTempo, put: v => { S.fTempo = v; } });
  function syncControls() {
    $('fMode').value = S.fMode;
    $('fEar').checked = S.fEar;
    keySel.value = S.fKey;
    // Brass band and tenor clef only where the instrument reads them.
    const id = TP.inst().id;
    $('fRead').querySelector('[value="band"]').disabled = !BAND[id];
    $('fRead').querySelector('[value="tenor"]').disabled = !TENOR[id];
    if ((S.fRead === 'band' && !BAND[id]) || (S.fRead === 'tenor' && !TENOR[id])) S.fRead = 'concert';
    $('fRead').value = S.fRead || 'concert';
    $('fReadRow').hidden = !BAND[id] && !TENOR[id];
    $('fBeats').value = S.fBeats;
    setTempo(S.fTempo);
    $('fTimedOpts').hidden = S.fMode !== 'timed';
    if (beatsDots) {
      beatsDots.hidden = S.fMode !== 'timed';
      if (S.fMode === 'timed') renderBeatDots(-1, false);
    }
    $('fHint').textContent = usingMic() ? {
      self: 'Play the note on your tuba — it moves on when it hears it. Space shows the answer.',
      auto: 'Play the note on your tuba — it moves on when it hears it. Space shows the answer.',
      timed: 'A new note every few beats. Play each one before the next arrives.',
    }[S.fMode] : {
      self: 'Finger the note, then press Space.',
      auto: `Just hold the right ${TP.inputWord()} — it moves on by itself.` + (TP.inst().kind === 'slide' ? '' : ' Open notes: press Space.'),
      timed: `A new note every few beats. Hold its ${TP.inputWord()} before the next one arrives.`,
    }[S.fMode];
    TP.setSubmitLabel(S.fMode === 'timed' ? (timed ? 'Stop' : 'Start') : usingMic() ? 'Show answer' : 'Submit');
  }
  for (const id of ['fMode', 'fKey', 'fBeats', 'fEar', 'fRead']) {
    $(id).addEventListener('change', e => {
      stopTimed();
      S.fRead = $('fRead').value;
      q = null;
      S.fMode = $('fMode').value;
      S.fKey = keySel.value;
      S.fBeats = Number($('fBeats').value);
      S.fEar = $('fEar').checked;
      save();
      e.target.blur();
      syncControls();
      renderGrid();
      start();
    });
  }

  function start() {
    if (S.fMode === 'timed') {
      q = null;
      draw();
      TP.setSubmitLabel('Start');
      say('Press Space to start. You get one bar of clicks first.');
      noteName.textContent = ' ';
    } else {
      TP.setSubmitLabel(usingMic() ? 'Show answer' : 'Submit');
      next();
    }
  }

  TP.modes.fingerings = {
    panel: 'panel-fingerings',
    valves: true,
    enter() {
      active = true;
      syncControls();
      renderScore();
      renderGrid();
      if (!q || S.fMode === 'timed') start(); else { TP.setSubmitLabel(usingMic() ? 'Show answer' : 'Submit'); draw(); }
    },
    leave() {
      active = false;
      clearTimeout(timer);
      clearTimeout(autoTimer);
      clearTimeout(reviewTimer);
      clearTimeout(flashTimer);
      TP.setValvesLocking(false);
      TP.setOpenCue('');
      stopTimed();
      if (phase === 'done') q = null; // answered: fresh note on return
      TP.setSubmitLabel('Submit');
    },
    settingsChanged() { gridDirty = true; renderGrid(); start(); },
    autoStart: () => S.fMode === 'timed' && !timed,
    preloadNotes: range,
    submit,
    hear() { if (q) TP.playSolo(q.midi); },
    key(k) {
      if (k === ' ' || k === 'enter') { submit(); return true; }
      if (k === 'h') { this.hear(); return true; }
      if (k === 'escape') { stopTimed(); return true; }
      if (S.fMode === 'timed' && (k === '+' || k === '=')) { setTempo(S.fTempo + 4); return true; }
      if (S.fMode === 'timed' && k === '-') { setTempo(S.fTempo - 4); return true; }
      return false;
    },
  };
})();
