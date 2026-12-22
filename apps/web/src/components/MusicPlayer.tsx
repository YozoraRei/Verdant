import { memo, useEffect, useRef, useState } from "react";
import { MUSIC_TRACKS } from "../config/audio.ts";

type Loop = "off" | "one" | "all";

function MusicPlayer() {
  const audio = useRef<HTMLAudioElement>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [volume, setVolume] = useState(0.6);
  const [loop, setLoop] = useState<Loop>("all");
  const [missing, setMissing] = useState(false);
  const track = MUSIC_TRACKS[index];

  useEffect(() => { if (audio.current) audio.current.volume = volume; }, [volume]);
  useEffect(() => {
    const player = audio.current;
    if (!player) return;
    if (!playing) player.pause();
    else player.play().catch(() => setPlaying(false));
  }, [playing, index]);

  // Selecting a track (or using previous/next) should immediately start that track.
  const select = (next: number) => {
    setMissing(false);
    setIndex((next + MUSIC_TRACKS.length) % MUSIC_TRACKS.length);
    setPlaying(true);
  };
  const onEnded = () => {
    if (loop === "off" && index === MUSIC_TRACKS.length - 1) setPlaying(false);
    else select(index + 1);
  };

  return (
    <div className="music">
      <audio ref={audio} src={track.src} preload="auto" autoPlay loop={loop === "one"} onEnded={onEnded} onError={() => { setMissing(true); setPlaying(false); }} />
      {open && <div className="music__panel" role="group" aria-label="Music player">
        <div className="music__tracks">
          {MUSIC_TRACKS.map((item, position) => <button key={item.id} type="button" aria-pressed={position === index} onClick={() => select(position)}>{item.name}</button>)}
        </div>
        <div className="music__row">
          <button type="button" aria-label="Previous track" onClick={() => select(index - 1)}>⏮</button>
          <button type="button" onClick={() => { if (missing) { setMissing(false); audio.current?.load(); } setPlaying(value => !value); }}>{playing ? "Pause" : "Play"}</button>
          <button type="button" aria-label="Next track" onClick={() => select(index + 1)}>⏭</button>
        </div>
        <label className="music__row">Volume<input type="range" min={0} max={1} step={0.05} value={volume} onChange={event => setVolume(Number(event.target.value))} /></label>
        <label className="music__row">Loop
          <select value={loop} onChange={event => setLoop(event.target.value as Loop)}>
            <option value="all">All tracks</option><option value="one">This track</option><option value="off">Off</option>
          </select>
        </label>
        {missing && <div role="status">{track.name} has no audio file yet.</div>}
      </div>}
      <button className={`workspace-toolbar__button${open ? " is-active" : ""}`} type="button" aria-label="Music" title="Music" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" /></svg>
      </button>
    </div>
  );
}

export default memo(MusicPlayer);
