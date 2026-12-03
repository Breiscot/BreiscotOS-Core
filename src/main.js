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
    return out.map(s => s.trim()).filter(Boolean);
}
function parseArgs(str) {
    const args = []; let cur = '', sq = false, dq = false, esc = false;
    for (let i = 0; i < str.length; i++) {
        const c = str[i];
        if (esc) { cur += c; esc = false; continue; }
        if (c === '\\' && !sq) { esc = true; continue; }
        if (c === "'" && !dq) { sq = !sq; continue; }
        if (c === '"' && !sq) { dq = !dq; continue; }
        if ((c === ' ' || c === '\t') && !sq && !dq) { if (cur) { args.push(cur); cur = ''; } continue; }
        cur += c;
    }
    if (cur) args.push(cur);
    return args;
}

function resolveCmd(name) {
    if (name.includes('/')) {
        const abs = k.vfs.normalize(shellState.cwd, name);
        const st = k.vfs.stat(abs);
        if (st.type !== 'file' || (st.mode & 0o111) === 0) throw new Error(name + ': Permission denied');
        return abs;
    }
    for (const dir of (shellState.env.PATH || '/bin').split(':')) {
        try {
            const cand = dir + '/' + name;
            const st = k.vfs.stat(cand);
            if (st.type === 'file' && (st.mode & 0o111) !== 0) return cand;
        } catch (e) {}
    }
    const err = new Error(name + ': Command not found');
    err.code = 'NOTFOUND';
    throw err;
}

async function runPipeline(cmds) {
    let prevR = null;
    const pids = [];
    for (let i = 0; i < cmds.length; i++) {
        const argv = cmds[i];
        let path;
        try { path = resolveCmd(argv[0]); }
        catch (e) { term.writeln('bsh: ' + e.message); if (prevR) { prevR.close(); prevR = null } return 127; }
        const isLast = i === cmds.length - 1;
        let pipeR = null, pipeW = null;
        if (!isLast) [pipeR, pipeW] = createPipe();
        const fakeParent = { pid: 0, cwd: shellState.cwd, env: shellState.env };
        const fdmap = { 0: prevR ?? stdinNull, 1: !isLast ? pipeW : screen, 2: screen };
        try { pids.push(k.spawn(path, argv, fakeParent, fdmap).pid); }
        catch (e) { term.writeln('bsh: ' + argv[0] + ': ' + e.message); if (pipeR) pipeR.close(); if (pipeW) pipeW.close(); if (prevR) prevR.close(); return 126; }
        if (prevR) { prevR.close(); prevR = null; }
        if (!isLast) { pipeW.close(); prevR = pipeR; }
    }
    let code = 0;
    for (const pid of pids) code = await k.waitpid(pid);
    return code;
}