import { useSyncExternalStore } from 'react'

// One audio player for the whole app: starting a clip stops the one playing (and any spoken prompt),
// the same button pauses it, and changing page stops it (App calls stopPlayback on every route change).
// Clips can be a time range of a longer recording (the full-interview transcript).

type Clip = { key: string; url: string; start?: number; end?: number }
let audio: HTMLAudioElement | null = null
let playing: string | null = null
let stopAt: number | undefined
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function stopPlayback() {
  audio?.pause()
  audio = null
  playing = null
  emit()
}

const blobs = new Map<string, Promise<string>>()
const localUrl = (url: string) => {
  if (!blobs.has(url)) blobs.set(url, fetch(url).then(async (r) => URL.createObjectURL(await r.blob())))
  return blobs.get(url)!
}

/** Play `clip`, or pause it if it is the one playing. */
export async function togglePlay(clip: Clip) {
  if (playing === clip.key) return stopPlayback()
  stopPlayback()
  ;(await import('./speak')).stopSpeaking()
  playing = clip.key
  emit()
  // A turn inside the whole recording: load it as a local blob so jumping to the turn always works.
  const src = clip.start !== undefined ? await localUrl(clip.url) : clip.url
  if (playing !== clip.key) return // another clip was started meanwhile
  const a = (audio = new Audio(src))
  stopAt = clip.end
  emit()
  const done = () => {
    if (audio === a) stopPlayback()
  }
  a.onended = a.onerror = done
  a.ontimeupdate = () => {
    if (stopAt !== undefined && a.currentTime >= stopAt) done()
  }
  if (clip.start) {
    await new Promise<void>((r) => {
      a.onloadedmetadata = () => r()
      a.load()
    })
    a.currentTime = clip.start
  }
  if (audio === a) a.play().catch(done)
}

/** True while the clip with this key is playing (re-renders on change). */
export const usePlaying = (key: string) =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => playing === key,
  )
