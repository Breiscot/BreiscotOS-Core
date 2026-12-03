// For the moment this is a "fake terminal", I will change it
import { Kernel } from './kernel/kernel.js';
import { FileDesc, createPipe, createNullFile } from './kernel/file.js';
import { installBin } from './userland/bin.js';

const term = new window.Terminal({
    cursorBlink: true, fontSize: 14,
    fontFamily: 'Menlo, Consolas, monospace',
    theme: { background: '#0a0a0c', foreground: '#e4e4e7', cursor: '#4ade80', selectionBackground: 'rgba(74,255,128,0.3)' }
});

term.open(document.getElementById('terminal'));
term.focus();
document.getElementById('window').addEventListener('click', () => term.focus());

const decoder = new TextDecoder();
const screen = new FileDesc({
    async read() { return new Uint8Array(0); },
    async write(data) { term.write(decoder.decode(data, { stream: true }).replace(/\n/g, '\r\n')); return data.length; },
    close() {},
});
const stdinNull = createNullFile();

const k = new Kernel();
installBin(k.vfs);
k.vfs.mkdirp('/etc');
k.vfs.mkdirp('/home/user');
k.vfs.writeFile('/etc/motd', 'Welcome to BreiscotOS Core — bsh\nkernel, syscalls.\n');
k.vfs.writeFile('/etc/hostname', 'breiscot\n');

const shellState = { cwd: '/', env: { PATH: '/bin', HOME: '/root', USER: 'root', TERM: 'xterm-256color' }};

function splitPipes(line) {
    const out = []; let cur = '', sq = false, dq = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === "'" && !dq) { sq = !sq; cur += c; continue; }
        if (c === '"' && !sq) { dq = !dq; cur += c; continue; }
        if (c === '|' && !sq && !dq) { out.push(cur); cur = ''; continue; }
        cur += c;
    }
    out.push(cur);
    return out.map
}