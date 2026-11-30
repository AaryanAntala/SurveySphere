import { spawn } from 'node:child_process'

/** Runs ffmpeg with `input` on stdin; resolves with stdout. Rejects if ffmpeg is missing or fails. */
export const ffmpeg = (args: string[], input?: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    const p = spawn('ffmpeg', ['-loglevel', 'error', ...args])
    const out: Buffer[] = []
    p.stdout.on('data', (d) => out.push(d))
    p.on('error', reject) // ffmpeg not installed
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg ${code}`))))
    p.stdin.on('error', () => {}) // ffmpeg exited before reading everything
    if (input) p.stdin.end(input)
    else p.stdin.end()
  })
