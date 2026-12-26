<script lang="ts">
  import { invoke } from '@tauri-apps/api/core';
  import { pictureDir } from '@tauri-apps/api/path';
  import { currentMonitor, getCurrentWindow, LogicalPosition, LogicalSize } from '@tauri-apps/api/window';
  import { open as pickFile } from '@tauri-apps/plugin-dialog';
  import { onMount } from 'svelte';
  import { command, getProperty, listenEvents, observeProperties, setProperty, type MpvFormat } from 'tauri-plugin-libmpv-api';
  import { fileExists, nameOf, nowShowing, siblings, stemOf, type OpenFile } from '../lib/file';
  import Icon from '../lib/Icon.svelte';
  import TitleBar from '../lib/TitleBar.svelte';
  import { opened, reached } from '../lib/library';
  import Toast from '../lib/Toast.svelte';
  import { zoomFactor } from '../lib/zoom';
  import engine from './engine.json';
  import { clock, describe, shift, trackName, type Track } from './format';
  import { dragFor, dragSeconds, third, type Drag } from './gestures';
  import Hud, { type Reading } from './Hud.svelte';
  import Playlist from './Playlist.svelte';
  import { recall, remember } from './resume';
  import SeekBar, { type Chapter } from './SeekBar.svelte';

  let { file }: { file: OpenFile } = $props();
  const win = getCurrentWindow();

  const observed = Object.entries(engine.observedProperties).map(([name, format]) => [name, format as MpvFormat, 'none'] as const);
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const LOUDEST = 130; // percent, about twice as loud as the file
  const HOLD = 2; // speed while the picture is held down
  const plain = { brightness: 0, contrast: 0, saturation: 0 };

  // svelte-ignore state_referenced_locally
  let path = $state(file.path);
  let paths = $state<string[]>([]);
  let paused = $state(true);
  let time = $state(0);
  let duration = $state(0);
  let cached = $state(0);
  let speed = $state(1);
  let volume = $state(Number(localStorage.getItem('volume') ?? 100));
  let muted = $state(false);
  let tracks = $state.raw<Track[]>([]);
  let chapters = $state.raw<Chapter[]>([]);
  let shape = $state({ w: 0, h: 0, codec: '' });
  let loaded = $state(false);
  let atEnd = $state(false);
  let again = $state(false); // the whole video repeats
  let onward = $state(localStorage.getItem('onward') !== 'off'); // the next video starts by itself
  let part = $state.raw<{ from: number; to: number | null } | null>(null); // the part that repeats
  let subScale = $state(Number(localStorage.getItem('subScale') ?? 1));
  let subDelay = $state(0);
  let audioDelay = $state(0);
  let colors = $state({ ...plain });
  let zoom = $state(0); // powers of two, as mpv counts it
  let fill = $state(false);
  let turn = $state(0);
  let reading = $state.raw<Reading | null>(null);
  let replay = false;
  let failure = $state('');

  let playlist = $state(false);
  let menu = $state<'speed' | 'repeat' | 'sub' | 'audio' | 'picture' | null>(null);
  let awake = $state(true);
  let mini = $state(false);
  let full = $state(false);
  let before: { size: LogicalSize; position: LogicalPosition; maximized: boolean } | null = null;
  let sleeper = 0;
  let toast: Toast;

  const index = $derived(paths.indexOf(path));
  const subs = $derived(tracks.filter((t) => t.type === 'sub'));
  const audio = $derived(tracks.filter((t) => t.type === 'audio'));
  const visible = $derived(awake || paused || menu !== null || playlist);
  const quality = $derived(shape.w ? describe(shape.w, shape.h, shape.codec) : '');

  const set = (name: string, value: string | number | boolean) => setProperty(name, value).catch((e) => toast.show(String(e), true));
  function toggle() {
    if (paused && atEnd) {
      // mpv pauses again if it is told to play before it has left the end
      replay = true;
      seek(0);
    } else set('pause', !paused);
  }

  function setAgain(on: boolean) {
    again = on;
    set('loop-file', on ? 'inf' : 'no');
  }
  function setOnward(on: boolean) {
    onward = on;
    localStorage.setItem('onward', on ? 'on' : 'off');
  }
  function clearPart() {
    if (!part) return;
    part = null;
    set('ab-loop-a', 'no');
    set('ab-loop-b', 'no');
  }
  /** First the start, then the end, then off again. */
  async function markPart() {
    if (!duration) return;
    if (!part) {
      part = { from: time, to: null };
      toast.show(`Repeat starts at ${clock(time)}. Press R at the end of the part.`);
    } else if (part.to === null) {
      const [from, to] = [Math.min(part.from, time), Math.max(part.from, time)];
      if (to - from < 0.5) return toast.show('Move further before you mark the end');
      part = { from, to };
      await set('ab-loop-a', String(from));
      await set('ab-loop-b', String(to));
      // mpv only turns back when it reaches the end, and it may be past it already
      seek(from);
      toast.show(`Repeating ${clock(from)} to ${clock(to)}`);
    } else {
      clearPart();
      toast.show('Repeat off');
    }
  }

  function setSubScale(to: number) {
    subScale = Math.round(Math.max(0.5, Math.min(3, to)) * 10) / 10;
    localStorage.setItem('subScale', String(subScale));
    set('sub-scale', subScale);
  }
  function setSubDelay(to: number) {
    subDelay = Math.round(to * 10) / 10;
    set('sub-delay', subDelay);
  }
  function setAudioDelay(to: number) {
    audioDelay = Math.round(to * 10) / 10;
    set('audio-delay', audioDelay);
  }
  let fading = 0;
  function show(next: Reading) {
    reading = next;
    clearTimeout(fading);
    fading = window.setTimeout(() => (reading = null), 900);
  }

  function setColor(name: keyof typeof plain, to: number) {
    colors[name] = Math.round(Math.max(-50, Math.min(50, to)));
    set(name, colors[name]);
  }
  function setBrightness(to: number) {
    setColor('brightness', to);
    show({ icon: 'sun', text: `Brightness ${100 + colors.brightness}%`, side: 'left', level: (colors.brightness + 50) / 100 });
  }
  function setZoom(to: number) {
    zoom = Math.round(Math.max(0, Math.min(2, to)) * 100) / 100;
    set('video-zoom', zoom);
    show({ icon: 'search', text: `Zoom ${Math.round(2 ** zoom * 100)}%`, side: 'middle' });
  }
  function setFill(on: boolean) {
    fill = on;
    set('panscan', on ? 1 : 0);
  }
  function setTurn(to: number) {
    turn = to % 360;
    set('video-rotate', String(turn)); // mpv refuses this one as a number
  }
  function resetPicture() {
    for (const name of Object.keys(plain) as (keyof typeof plain)[]) setColor(name, 0);
    if (zoom) setZoom(0);
    if (fill) setFill(false);
    if (turn) setTurn(0);
  }

  function moveSubs(by: number) {
    if (!subs.some((t) => t.selected)) return toast.show('Subtitles are off');
    setSubDelay(subDelay + by);
    toast.show(`Subtitles: ${shift(subDelay)}`);
  }

  // Subtitles move up while the controls cover the bottom of the picture
  $effect(() => { if (loaded) set('sub-pos', visible && !mini ? Math.round(100 - (150 / innerHeight) * 100) : 100); });

  function onproperty(name: string, data: unknown) {
    switch (name) {
      case 'pause': paused = data as boolean; break;
      case 'time-pos': { const t = (data as number | null) ?? 0; if (Math.abs(t - time) >= 0.1 || t === 0) time = t; break; }
      case 'duration': duration = (data as number | null) ?? 0; break;
      case 'demuxer-cache-time': cached = (data as number | null) ?? 0; break;
      case 'speed': speed = data as number; break;
      case 'volume': volume = Math.round(data as number); localStorage.setItem('volume', String(Math.min(100, volume))); break; // extra loud is for one sitting
      case 'mute': muted = data as boolean; break;
      case 'eof-reached':
        atEnd = !!data;
        if (atEnd) ended();
        else if (replay) { replay = false; set('pause', false); }
        break;
      case 'track-list': tracks = (data as Track[] | null) ?? []; break;
      case 'chapter-list': chapters = (data as Chapter[] | null) ?? []; break;
      case 'video-params/w': shape.w = (data as number | null) ?? 0; break;
      case 'video-params/h': shape.h = (data as number | null) ?? 0; break;
      case 'video-format': shape.codec = (data as string | null) ?? ''; break;
    }
  }

  async function load(next: string) {
    keepPlace();
    path = next;
    loaded = false;
    failure = '';
    time = duration = cached = 0;
    atEnd = false;
    win.setTitle(nameOf(next));
    nowShowing(next);
    opened(next, 'video');
    // These belong to one video. Size and "repeat this video" stay.
    clearPart();
    if (subDelay) setSubDelay(0);
    if (audioDelay) setAudioDelay(0);
    if (zoom) setZoom(0);
    if (fill) setFill(false);
    if (turn) setTurn(0);
    reading = null;
    try {
      await setProperty('start', String(recall(next)));
      await command('loadfile', [next]);
      await setProperty('pause', false);
    } catch (e) {
      failure = `This video could not be opened. ${e}`;
    }
    await refresh();
  }
  /** Files may have come or gone in the folder. */
  async function refresh() {
    const from = path;
    const folder = await siblings(from);
    if (path !== from) return;
    if (folder.paths.join('|') !== paths.join('|')) paths = folder.paths;
    // The same name may have been typed in another case
    path = paths[folder.index];
  }
  async function explain() {
    const failed = path;
    const found = await fileExists(failed);
    if (path === failed) failure = found ? 'This video could not be played. The file may be damaged.' : 'This video is no longer there.';
  }
  const keepPlace = () => {
    if (!loaded || !duration) return;
    remember(path, time, duration);
    reached(path, time, duration);
  };
  function ended() {
    remember(path, duration, duration);
    reached(path, duration, duration);
    if (onward && index >= 0 && index < paths.length - 1) load(paths[index + 1]);
  }
  function step(by: number) {
    const to = paths[index + by];
    if (to) load(to);
    else if (by < 0) seek(0);
  }

  /** The engine started with the window, so anything it reported before the page was listening is read here. */
  async function start() {
    await invoke('start_player');
    await setProperty('volume', volume);
    await setProperty('sub-scale', subScale);
    if (recall(path)) return load(path);
    win.setTitle(nameOf(path));
    for (const [name, format] of observed) {
      // Read as a list, an empty chapter list crashes the engine wrapper, so lists are read as text
      const list = format === 'node';
      const value = await getProperty(name, list ? 'string' : format).catch(() => null);
      onproperty(name, list && value ? JSON.parse(value as string) : value);
    }
    if (await getProperty('idle-active', 'flag')) return explain();
    loaded ||= duration > 0;
    await setProperty('pause', false);
    await refresh();
  }

  onMount(() => {
    const stops: (() => void)[] = [];
    (async () => {
      try {
        // Listening starts first, or the opening values are missed
        stops.push(await observeProperties(observed, ({ name, data }) => onproperty(name, data)));
        stops.push(await listenEvents((e) => {
          if (e.event === 'file-loaded') { loaded = true; failure = ''; }
          if (e.event === 'end-file' && e.reason === 'error') explain();
        }));
        await start();
      } catch (e) {
        failure = `The video engine could not start. ${e}`;
      }
    })();
    const timer = setInterval(keepPlace, 5000);
    // The mpv plugin shuts the player down when the window closes
    win.onCloseRequested(keepPlace).then((stop) => stops.push(stop));
    win.onResized(async () => { full = await win.isFullscreen(); }).then((stop) => stops.push(stop));
    win.onFocusChanged(({ payload: focused }) => { if (focused) refresh(); }).then((stop) => stops.push(stop));
    const onsubtitle = (e: Event) => addSubtitle((e as CustomEvent<string>).detail);
    addEventListener('subtitle', onsubtitle);
    wake();
    return () => { clearInterval(timer); removeEventListener('subtitle', onsubtitle); stops.forEach((s) => s()); };
  });

  function wake() {
    awake = true;
    clearTimeout(sleeper);
    sleeper = window.setTimeout(() => (awake = false), 2500);
  }

  function seek(to: number, exact = true) {
    time = Math.max(0, Math.min(to, duration));
    command('seek', [time, exact ? 'absolute+exact' : 'absolute+keyframes']).catch(() => {});
  }
  const skip = (by: number) => seek(time + by);
  const stepFrame = (name: string) => command(name).catch(() => {}); // there may be no video
  function setVolume(v: number) {
    volume = Math.max(0, Math.min(LOUDEST, Math.round(v)));
    if (muted) set('mute', false);
    set('volume', volume);
  }
  function showVolume() {
    show({ icon: volume ? 'volume' : 'muted', text: `Volume ${volume}%`, side: 'right', level: volume / LOUDEST });
  }
  function turnVolume(by: number) {
    setVolume(volume + by);
    showVolume();
  }

  // Gestures on the picture: drag to seek, or up and down for brightness and volume; hold for double speed
  interface Press { id: number; x: number; y: number; volume: number; brightness: number; time: number; kind: Drag | null; speed: number | null; to: number }
  let press: Press | null = null;
  let holding = 0;
  let used = false; // the press did something, so it is not also a click
  let touched = false;
  let lastTap = 0;
  let lastSeek = 0;

  function onpointerdown(e: PointerEvent) {
    touched = e.pointerType === 'touch';
    used = false;
    if (e.button !== 0) return;
    if (mini) {
      if (e.detail === 1) win.startDragging();
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, volume, brightness: colors.brightness, time, kind: null, speed: null, to: time };
    holding = window.setTimeout(() => {
      if (!press || press.kind || paused) return;
      press.speed = speed;
      used = true;
      set('speed', HOLD);
      reading = { icon: 'next', text: `${HOLD}x while held`, side: 'middle' };
    }, 500);
  }
  function onpointermove(e: PointerEvent) {
    if (!press || press.id !== e.pointerId || press.speed !== null) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    press.kind ??= dragFor(dx, dy, press.x, innerWidth);
    if (!press.kind) return;
    clearTimeout(holding);
    used = true;
    const up = -dy / (innerHeight * 0.7);
    if (press.kind === 'volume') {
      setVolume(press.volume + up * LOUDEST);
      showVolume();
    } else if (press.kind === 'brightness') setBrightness(press.brightness + up * 100);
    else if (duration) {
      press.to = Math.max(0, Math.min(duration, press.time + dragSeconds(dx, innerWidth, duration)));
      const by = Math.round(press.to - press.time);
      show({ icon: by < 0 ? 'previous' : 'next', text: `${clock(press.to)}  ${by < 0 ? '-' : '+'}${clock(Math.abs(by))}`, side: 'middle' });
      if (performance.now() - lastSeek > 60) { lastSeek = performance.now(); seek(press.to, false); }
    }
  }
  function onpointerup(e: PointerEvent) {
    if (!press || press.id !== e.pointerId) return;
    clearTimeout(holding);
    if (press.speed !== null) {
      set('speed', press.speed);
      reading = null;
    } else if (press.kind === 'seek' && duration) seek(press.to);
    press = null;
  }
  function onclick(e: MouseEvent) {
    if (used) return;
    if (menu || playlist) { menu = null; playlist = false; return; }
    if (mini) return;
    if (!touched) return toggle();
    // A finger: one tap shows or hides the controls, a second one skips or pauses
    const twice = e.timeStamp - lastTap < 300;
    lastTap = e.timeStamp;
    if (!twice) {
      if (awake) { clearTimeout(sleeper); awake = false; } else wake();
      return;
    }
    const at = third(e.clientX, innerWidth);
    if (at === 'middle') toggle();
    else {
      skip(at === 'left' ? -10 : 10);
      show({ icon: at === 'left' ? 'back' : 'forward', text: at === 'left' ? '10 seconds back' : '10 seconds on', side: at });
    }
  }
  function onwheel(e: WheelEvent) {
    if (e.ctrlKey) { e.preventDefault(); setZoom(zoom + Math.log2(zoomFactor(e))); } // also a touchpad pinch
    else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) skip(Math.sign(e.deltaX) * 2);
    else turnVolume(-Math.sign(e.deltaY) * 5);
  }

  function nextSubtitle() {
    const at = subs.findIndex((t) => t.selected) + 1;
    set('sid', subs[at] ? String(subs[at].id) : 'no');
    toast.show(subs[at] ? `Subtitles: ${trackName(subs[at], at + 1)}` : subs.length ? 'Subtitles off' : 'This video has no subtitles');
  }
  function nextAudio() {
    if (audio.length < 2) return toast.show(audio.length ? 'This video has one audio track' : 'This video has no audio');
    const at = (audio.findIndex((t) => t.selected) + 1) % audio.length;
    set('aid', String(audio[at].id));
    toast.show(`Audio: ${trackName(audio[at], at + 1)}`);
  }

  async function addSubtitle(chosen: string) {
    try {
      await command('sub-add', [chosen, 'select']);
      toast.show(`Subtitles: ${nameOf(chosen)}`);
    } catch {
      toast.show('Those subtitles could not be read', true);
    }
  }
  async function browseSubtitle() {
    menu = null;
    const chosen = await pickFile({ title: 'Load subtitles', filters: [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'vtt', 'sub'] }] });
    if (chosen) addSubtitle(chosen);
  }

  async function screenshot() {
    const stamp = `${clock(time).replaceAll(':', '-')}.${String(Math.floor((time % 1) * 1000)).padStart(3, '0')}`;
    const out = `${await pictureDir()}\\${stemOf(path)} ${stamp}.png`;
    try {
      await command('screenshot-to-file', [out, 'video']);
      toast.show('Screenshot saved to Pictures');
    } catch (e) {
      toast.show(`The screenshot could not be saved. ${e}`, true);
    }
  }

  async function toggleFull() {
    if (mini) await toggleMini();
    full = !(await win.isFullscreen());
    await win.setFullscreen(full);
  }
  async function toggleMini() {
    menu = null;
    playlist = false;
    if (!mini) {
      if (await win.isFullscreen()) await win.setFullscreen(false);
      const maximized = await win.isMaximized();
      if (maximized) await win.toggleMaximize();
      const factor = await win.scaleFactor();
      before = { maximized, size: (await win.innerSize()).toLogical(factor), position: (await win.outerPosition()).toLogical(factor) };
      const w = 400;
      const h = Math.round(Math.min(400, Math.max(160, shape.w ? (w * shape.h) / shape.w : 225)));
      const monitor = await currentMonitor();
      mini = true;
      await win.setMinSize(new LogicalSize(240, 135));
      await win.setSize(new LogicalSize(w, h));
      await win.setAlwaysOnTop(true);
      if (monitor) {
        const size = monitor.workArea.size.toLogical(monitor.scaleFactor);
        const at = monitor.workArea.position.toLogical(monitor.scaleFactor);
        await win.setPosition(new LogicalPosition(at.x + size.width - w - 24, at.y + size.height - h - 24));
      }
    } else {
      mini = false;
      await win.setAlwaysOnTop(false);
      await win.setMinSize(new LogicalSize(640, 420));
      if (before) {
        await win.setSize(before.size);
        await win.setPosition(before.position);
        if (before.maximized) await win.toggleMaximize();
      }
    }
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey) return;
    wake();
    const el = e.target as HTMLElement;
    if (el.matches?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
    if (el.matches?.('input') && e.key.startsWith('Arrow')) return;
    const keys: Record<string, () => void> = {
      ' ': toggle, k: toggle, MediaPlayPause: toggle, MediaTrackNext: () => step(1), MediaTrackPrevious: () => step(-1),
      ArrowLeft: () => skip(-5), ArrowRight: () => skip(5), j: () => skip(-10), l: () => skip(10),
      ArrowUp: () => turnVolume(5), ArrowDown: () => turnVolume(-5), m: () => set('mute', !muted),
      '-': () => setBrightness(colors.brightness - 5), '=': () => setBrightness(colors.brightness + 5), z: () => setFill(!fill), o: () => setTurn(turn + 90),
      f: toggleFull, F11: toggleFull, i: toggleMini, s: screenshot, p: () => (playlist = !playlist),
      n: () => step(1), b: () => step(-1), PageDown: () => step(1), PageUp: () => step(-1),
      c: nextSubtitle, a: nextAudio, r: markPart, g: () => moveSubs(-0.1), h: () => moveSubs(0.1),
      '[': () => set('speed', Math.max(0.25, speed - 0.25)), ']': () => set('speed', Math.min(4, speed + 0.25)), Backspace: () => set('speed', 1),
      ',': () => stepFrame('frame-back-step'), '.': () => stepFrame('frame-step'),
      Home: () => seek(0), End: () => seek(duration - 1),
      Escape: () => { if (menu) menu = null; else if (playlist) playlist = false; else if (full) toggleFull(); else if (mini) toggleMini(); },
    };
    const digit = /^[0-9]$/.test(e.key) ? () => seek((duration * Number(e.key)) / 10) : undefined;
    const run = digit ?? keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (run) { e.preventDefault(); run(); }
  }
</script>

{#snippet adjust(name: string, value: string, less: string, more: string, change: (by: number) => void, reset: () => void)}
  <div class="adjust" role="group" aria-label={name}>
    <span>{name}</span>
    <button aria-label={less} title={less} onclick={() => change(-1)}><Icon name="minus" size={16} /></button>
    <button class="value" title="Reset" onclick={reset}>{value}</button>
    <button aria-label={more} title={more} onclick={() => change(1)}><Icon name="plus" size={16} /></button>
  </div>
{/snippet}

<svelte:window {onkeydown} onpointermove={wake} />
<svelte:document onpointerleave={() => { if (!paused) awake = false; }} />

<div class={['screen', { hidden: !visible, mini }]}>
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="surface" {onclick} {onpointerdown} {onpointermove} {onpointerup} onpointercancel={onpointerup} {onwheel}
    ondblclick={() => { if (mini) toggleMini(); else if (!touched) toggleFull(); }}></div>

  {#if failure}<p class="failure">{failure}</p>{/if}
  {#if reading && !mini}<Hud {reading} />{/if}

  {#if mini}
    <div class="small chrome">
      <button class="icon-btn play" aria-label={paused ? 'Play' : 'Pause'} onclick={toggle}><Icon name={paused ? 'play' : 'pause'} /></button>
      <button class="icon-btn" aria-label="Leave mini player" title="Leave mini player (I)" onclick={toggleMini}><Icon name="fullscreen" /></button>
      <button class="icon-btn" aria-label="Close" onclick={() => win.close()}><Icon name="close" /></button>
    </div>
  {:else}
    {#if !full}<div class="chrome head"><TitleBar name={nameOf(path)} detail={quality} look="clear" /></div>{/if}
    {#if playlist}<Playlist {paths} current={path} seconds={duration} onpick={(p) => { if (p !== path) load(p); }} />{/if}

    <div class="bar glass chrome">
      <SeekBar {time} {duration} {cached} {chapters} {part} onseek={seek} />
      <div class="row">
        <button class="icon-btn" aria-label="Previous" title="Previous (B)" onclick={() => step(-1)}><Icon name="previous" /></button>
        <button class="icon-btn skip" aria-label="Back 10 seconds" title="Back 10 seconds (J)" onclick={() => skip(-10)}><Icon name="back" /></button>
        <button class="icon-btn play" aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play (Space)' : 'Pause (Space)'} onclick={toggle}><Icon name={paused ? 'play' : 'pause'} /></button>
        <button class="icon-btn skip" aria-label="Forward 10 seconds" title="Forward 10 seconds (L)" onclick={() => skip(10)}><Icon name="forward" /></button>
        <button class="icon-btn" aria-label="Next" title="Next (N)" disabled={index < 0 || index >= paths.length - 1} onclick={() => step(1)}><Icon name="next" /></button>
        <button class="icon-btn" aria-label={muted ? 'Unmute' : 'Mute'} title="Mute (M)" onclick={() => set('mute', !muted)}><Icon name={muted || !volume ? 'muted' : 'volume'} /></button>
        <input class="level volume" type="range" min="0" max={LOUDEST} aria-label="Volume" value={muted ? 0 : volume} style:--fill="{muted ? 0 : (volume / LOUDEST) * 100}%" style:--full="{(100 / LOUDEST) * 100}%" oninput={(e) => turnVolume(e.currentTarget.valueAsNumber - volume)} onpointerup={(e) => e.currentTarget.blur()} />
        <button class="icon-btn sun" aria-label="Reset brightness" title="Brightness (- and =)" onclick={() => setBrightness(0)}><Icon name="sun" /></button>
        <input class="level brightness" type="range" min="-50" max="50" aria-label="Brightness" value={colors.brightness} style:--fill="{colors.brightness + 50}%" style:--full="100%" oninput={(e) => setBrightness(e.currentTarget.valueAsNumber)} onpointerup={(e) => e.currentTarget.blur()} />
        <span class="space"></span>

        <div class="holder">
          <button class={['speed', { on: menu === 'speed' }]} aria-haspopup="menu" aria-expanded={menu === 'speed'} onclick={() => (menu = menu === 'speed' ? null : 'speed')}>{Number.isInteger(speed) ? speed.toFixed(1) : speed}x<span>&nbsp;speed</span></button>
          {#if menu === 'speed'}
            <div class="menu glass" role="menu">
              {#each speeds as s (s)}<button role="menuitemradio" aria-checked={s === speed} onclick={() => { set('speed', s); menu = null; }}><i>{#if s === speed}<Icon name="check" size={16} />{/if}</i>{s}x</button>{/each}
            </div>
          {/if}
        </div>
        <div class="holder">
          <button class={['icon-btn', { on: menu === 'repeat' || again || part }]} aria-label="Repeat" title="Repeat (R marks a part)" aria-haspopup="menu" aria-expanded={menu === 'repeat'} onclick={() => (menu = menu === 'repeat' ? null : 'repeat')}><Icon name="repeat" /></button>
          {#if menu === 'repeat'}
            <div class="menu glass" role="menu">
              <button role="menuitemcheckbox" aria-checked={again} onclick={() => { setAgain(!again); menu = null; }}><i>{#if again}<Icon name="check" size={16} />{/if}</i>Repeat this video</button>
              <button role="menuitemcheckbox" aria-checked={onward} onclick={() => { setOnward(!onward); menu = null; }}><i>{#if onward}<Icon name="check" size={16} />{/if}</i>Go on to the next video</button>
              <hr />
              <button role="menuitem" onclick={() => { markPart(); menu = null; }}><i></i>{!part ? 'Repeat a part from here' : part.to === null ? 'End the part here' : 'Stop repeating the part'}</button>
              {#if part && part.to === null}<button role="menuitem" onclick={() => { clearPart(); menu = null; }}><i></i>Forget the start</button>{/if}
            </div>
          {/if}
        </div>
        <div class="holder">
          <button class={['icon-btn', { on: menu === 'sub' }]} aria-label="Subtitles" title="Subtitles (C)" aria-haspopup="menu" aria-expanded={menu === 'sub'} onclick={() => (menu = menu === 'sub' ? null : 'sub')}><Icon name="subtitles" /></button>
          {#if menu === 'sub'}
            <div class="menu glass" role="menu">
              <button role="menuitemradio" aria-checked={!subs.some((t) => t.selected)} onclick={() => { set('sid', 'no'); menu = null; }}><i>{#if !subs.some((t) => t.selected)}<Icon name="check" size={16} />{/if}</i>Off</button>
              {#each subs as t, n (t.id)}<button role="menuitemradio" aria-checked={!!t.selected} onclick={() => { set('sid', String(t.id)); menu = null; }}><i>{#if t.selected}<Icon name="check" size={16} />{/if}</i>{trackName(t, n + 1)}</button>{/each}
              <hr />
              <button role="menuitem" onclick={browseSubtitle}><i><Icon name="plus" size={16} /></i>Load a file...</button>
              <hr />
              {@render adjust('Size', `${Math.round(subScale * 100)}%`, 'Smaller subtitles', 'Larger subtitles', (by) => setSubScale(subScale + by * 0.1), () => setSubScale(1))}
              {@render adjust('Timing', shift(subDelay), 'Subtitles earlier', 'Subtitles later', (by) => setSubDelay(subDelay + by * 0.1), () => setSubDelay(0))}
            </div>
          {/if}
        </div>
        <div class="holder">
          <button class={['icon-btn', { on: menu === 'audio' }]} aria-label="Audio track" title="Audio track (A)" aria-haspopup="menu" aria-expanded={menu === 'audio'} onclick={() => (menu = menu === 'audio' ? null : 'audio')}><Icon name="audio" /></button>
          {#if menu === 'audio'}
            <div class="menu glass" role="menu">
              {#each audio as t, n (t.id)}<button role="menuitemradio" aria-checked={!!t.selected} onclick={() => { set('aid', String(t.id)); menu = null; }}><i>{#if t.selected}<Icon name="check" size={16} />{/if}</i>{trackName(t, n + 1)}</button>{:else}<p>No audio in this video</p>{/each}
              {#if audio.length}
                <hr />
                {@render adjust('Timing', shift(audioDelay), 'Audio earlier', 'Audio later', (by) => setAudioDelay(audioDelay + by * 0.1), () => setAudioDelay(0))}
              {/if}
            </div>
          {/if}
        </div>
        <div class="holder">
          <button class={['icon-btn', { on: menu === 'picture' }]} aria-label="Picture" title="Picture" aria-haspopup="menu" aria-expanded={menu === 'picture'} onclick={() => (menu = menu === 'picture' ? null : 'picture')}><Icon name="sliders" /></button>
          {#if menu === 'picture'}
            <div class="menu glass" role="menu">
              {@render adjust('Brightness', `${100 + colors.brightness}%`, 'Darker', 'Brighter', (by) => setBrightness(colors.brightness + by * 5), () => setColor('brightness', 0))}
              {@render adjust('Contrast', `${100 + colors.contrast}%`, 'Less contrast', 'More contrast', (by) => setColor('contrast', colors.contrast + by * 5), () => setColor('contrast', 0))}
              {@render adjust('Color', `${100 + colors.saturation}%`, 'Less color', 'More color', (by) => setColor('saturation', colors.saturation + by * 5), () => setColor('saturation', 0))}
              {@render adjust('Zoom', `${Math.round(2 ** zoom * 100)}%`, 'Zoom out', 'Zoom in', (by) => setZoom(zoom + by * 0.1), () => setZoom(0))}
              <hr />
              <button role="menuitemcheckbox" aria-checked={fill} onclick={() => setFill(!fill)}><i>{#if fill}<Icon name="check" size={16} />{/if}</i>Fill the window (Z)</button>
              <button role="menuitem" onclick={() => setTurn(turn + 90)}><i><Icon name="rotate" size={16} /></i>Rotate (O)</button>
              <button role="menuitem" onclick={resetPicture}><i><Icon name="undo" size={16} /></i>Reset the picture</button>
            </div>
          {/if}
        </div>
        <button class="icon-btn" aria-label="Take screenshot" title="Screenshot (S)" onclick={screenshot}><Icon name="camera" /></button>
        <button class="icon-btn" aria-label="Mini player" title="Mini player (I)" onclick={toggleMini}><Icon name="mini" /></button>
        <button class={['icon-btn', { on: playlist }]} aria-label="Playlist" title="Playlist (P)" aria-pressed={playlist} onclick={() => (playlist = !playlist)}><Icon name="playlist" /></button>
        <button class="icon-btn full" aria-label="Full screen" title="Full screen (F)" onclick={toggleFull}><Icon name="fullscreen" /></button>
      </div>
    </div>
  {/if}
</div>
<Toast bind:this={toast} />

<style>
  .screen { position: absolute; inset: 0; color: #fff; container-type: inline-size; }
  .screen.hidden { cursor: none; }
  .surface { position: absolute; inset: 0; touch-action: none; }
  .chrome { transition: opacity 0.18s; }
  .hidden .chrome { opacity: 0; pointer-events: none; }
  .hidden .chrome:has(:focus-visible) { opacity: 1; pointer-events: auto; }
  .head { position: absolute; inset: 0 0 auto; }
  .bar { position: absolute; left: 20px; right: 20px; bottom: 20px; padding: 18px 22px 12px; border-radius: 24px; display: flex; flex-direction: column; gap: 10px; }
  .row { display: flex; align-items: center; gap: 6px; }
  .play, .play:hover:not(:disabled) { background: var(--accent); color: var(--on-accent); }
  .space { flex: 1; }
  .level { appearance: none; width: 96px; height: 28px; margin: 0; background: transparent; cursor: pointer; }
  .level::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background:
    linear-gradient(to right, transparent var(--fill), #5a5168 var(--fill)),
    linear-gradient(to right, #fff var(--full), #ffc3e1 var(--full)); }
  .level::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; margin-top: -4px; border-radius: 50%; background: #fff; opacity: 0; }
  .level:hover::-webkit-slider-thumb, .level:focus-visible::-webkit-slider-thumb { opacity: 1; }
  .speed { height: 44px; padding: 0 10px; border: 0; border-radius: 12px; background: transparent; font-size: 13px; white-space: nowrap; }
  .speed:hover, .speed.on { background: rgba(255, 255, 255, 0.12); }
  .holder { position: relative; }
  .menu { position: absolute; bottom: 56px; right: 0; min-width: 170px; max-height: calc(100vh - 160px); overflow-y: auto; padding: 6px; border-radius: 16px; background: rgba(22, 12, 40, 0.94); }
  .menu button { width: 100%; height: 38px; display: flex; align-items: center; gap: 8px; padding: 0 14px 0 8px; border: 0; border-radius: 10px; background: transparent; font-size: 13px; text-align: left; white-space: nowrap; }
  .menu button:hover { background: rgba(255, 255, 255, 0.1); }
  .menu button[aria-checked='true'] { color: var(--accent); }
  .menu i { width: 16px; display: inline-flex; }
  .menu hr { margin: 6px 8px; border: 0; border-top: 1px solid var(--line); }
  .adjust { display: flex; align-items: center; padding-left: 32px; font-size: 13px; }
  .adjust span { flex: 1; padding-right: 16px; }
  .menu .adjust button { width: 34px; justify-content: center; padding: 0; }
  .menu .adjust .value { width: 92px; font-variant-numeric: tabular-nums; }
  .menu p { margin: 8px 12px; font-size: 13px; opacity: 0.8; white-space: nowrap; }
  .small { position: absolute; inset: auto 0 10px; display: flex; justify-content: center; gap: 6px; }
  .small .icon-btn:not(.play) { background: var(--glass); }
  .failure { position: absolute; inset: 40% 40px auto; text-align: center; font-size: 16px; }
  .brightness { width: 72px; }
  @container (max-width: 1040px) { .sun, .brightness { display: none; } }
  @container (max-width: 880px) { .skip { display: none; } }
  @container (max-width: 760px) { .volume, .speed span { display: none; } .bar { left: 10px; right: 10px; bottom: 10px; padding: 14px 12px 8px; } .row { gap: 0; } }
</style>
