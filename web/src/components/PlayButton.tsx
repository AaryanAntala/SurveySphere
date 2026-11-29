import { togglePlay, usePlaying } from '../lib/player'
import { Icon } from './Icon'

/** ▶ / ❚❚ for one clip. Only one clip plays at a time across the app. */
export function PlayButton({ id, url, start, end, label, size = 12 }: { id: string; url: string; start?: number; end?: number; label: string; size?: number }) {
  const playing = usePlaying(id)
  return (
    <button className="play" data-playing={playing} onClick={() => togglePlay({ key: id, url, start, end })} aria-label={playing ? `Pause: ${label}` : label} aria-pressed={playing}>
      <Icon name={playing ? 'pause' : 'play'} size={size} />
    </button>
  )
}
