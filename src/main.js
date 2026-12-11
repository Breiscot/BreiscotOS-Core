// For the moment this is a "fake terminal", I will change it
import { Kernel } from './kernel/kernel.js';
import { FileDesc, createPipe, createNullFile } from './kernel/file.js';
import { installBin } from './userland/bin.js';

const term = new window.Terminal({
    cursorBlink: true, fontSize: 14,
    fontFamily: 'Menlo, Consolas, monospace',
    theme: { background: '#0a0a0c', foreground: '#e4e4e7', cursor: '#4ade80', selectionBackground: 'rgba(74,255,128,0.3)' }
});

const fit = new window.FitAddon.FitAddon();
term.loadAddon(fit);

term.open(document.getElementById('terminal'));
fit.fit();
new ResizeObserver(() => fit.fit()).observe(document.getElementById('terminal'));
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
window.k = k;
window.term = term;
installBin(k.vfs);
k.vfs.mkdirp('/etc');
k.vfs.mkdirp('/home/user');
k.vfs.writeFile('/etc/motd', 'Welcome to BreiscotOS Core — bsh\nkernel, syscalls.\n');
k.vfs.writeFile('/etc/hostname', 'breiscot\n');

const shellState = { cwd: '/', lastStatus: 0, env: { PATH: '/bin', HOME: '/root', USER: 'root', TERM: 'xterm-256color' }};

function readVar(line, i) {
    const n = line[i + 1];
    let name, end;
    if (n === '?') { name = '?'; end = i + 1; }
    else if (n === '{') {
        const close = line.indexOf('}', i + 2);
        if (close === -1) return { value: '$', end: i };
        name = line.slice(i + 2, close); end = close;
    }
    else if (n && /[A-Za-z_]/.test(n)) {
        let j = i + 1;
        while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) j++;
        name = line.slice(i + 1, j); end = j - 1;
    }
    else return { value: '$', end: i };
    const value = name === '?' ? String(shellState.lastStatus) : (shellState.env[name] ?? '');
    return { value, end };
}

function tokenize(line) {
    const tokens = [];
    let cur = '', has = false, sq = false, dq = false;

    const push = () => {
        if (has) tokens.push({ t: 'word', v: cur });
        cur = ''; has = false;
    };

    for (let i = 0; i < line.length; i++) {
        const c = line[i];

        if (sq) {
            if (c === "'") sq = false; else cur += c;
            continue;
        }
        if (dq) {
            if (c === "'") dq = false;
            else if (c === '\\' && i + 1 < line.length && '"\\$'.includes(line[i + 1])) cur += line[++i];
            else if (c === '$') { const r = readVar(line, i); cur += r.value; i = r.end; }
            else cur += c;
            continue; 
        }

        if (c === "'") { sq = true; has = true; continue; }
        if (c === '"') { dq = true; has = true; continue; }
        if (c === '\\') { if (i + 1 < line.length) { cur += line[++i]; has = true; } continue; }
        if (c === '$') { const r = readVar(line, i); cur += r.value; i = r.end; if (r.value) has = true; continue; }
        if (c === ' ' || c === '\t') { push(); continue; }

        if (c === '|' || c === '<' || c === '>') {
            let fd = null;
            if (c === '>' && cur === '2' && has) { cur = ''; has = false; fd = 2; }
            else push();
            let op = c;
            if ( c === '>' && line[i + 1] === '>') { op = '>>'; i++; }
            tokens.push({ t: 'op', v: op, fd });
            continue;
        }

        cur += c; has = true;
    }
    if (sq || dq) throw new Error('Unterminated quote');
    push();
    return tokens;
}

function parseLine(line) {
    const tokens = tokenize(line);
    const cmds = [];
    const fresh = () => ({ argv: [], in: null, out: null, err: null });
    let cmd = fresh();

    for (let i = 0; i < tokens.length; i++) {
        const tk = tokens[i];
        if (tk.t === 'word') { cmd.argv.push(tk.v); continue; }

        if (tk.t === '|') {
            if (!cmd.argv.length) throw new Error("Syntax error: unexpected `|'");
            cmds.push(cmd); cmd = fresh();
            continue;
        }

        // otherwise is a redirect
        const target = tokens[++i];
        if (!target || target.t !== 'word') throw new Error("Syntax error: unexpected end of line `newline'");
        if (tk.v === '<') cmd.in = { path: target.v };
        else if (tk.fd === 2) cmd.err = { path: target.v, append: tk.v === '>>' };
        else cmd.out = { path: target.v, append: tk.v === '>>' };
    }

    if (cmd.argv.length) cmds.push(cmd);
    else if (cmds.length) throw new Error("Syntax error near unexpected `|'");
    return cmds;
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
    let failed = 0;

    for (let i = 0; i < cmds.length && !failed; i++) {
        const cmd = cmds[i];
        const isLast = i === cmds.length - 1;
        const toClose = [];
        let pipeR = null, pipeW = null;

        try {
            const path = resolveCmd(cmd.argv[0]);

            let stdin = prevR ?? stdinNull;
            if (cmd.in) { stdin = k.openFile(shellState.cwd, cmd.in.path, 'r'); toClose.push(stdin); }

            let stdout = screen;
            if (!isLast) { [pipeR, pipeW] = createPipe(); stdout = pipeW; }
            if (cmd.out) { stdout = k.openFile(shellState.cwd, cmd.out.path, cmd.out.append ? 'a' : 'w'); toClose.push(stdout); }

            let stderr = screen;
            if (cmd.err) { stderr = k.openFile(shellState.cwd, cmd.err.path, cmd.err.append ? 'a' : 'w'); toClose.push(stderr); }

            const fakeParent = { pid: 0, cwd: shellState.cwd, env: shellState.env };
            pids.push(k.spawn(path, cmd.argv, fakeParent, { 0: stdin, 1: stdout, 2: stderr }).pid);

            if (pipeW) pipeW.close();
        } catch (e) {
            term.writeln('bsh: ' + e.message);
            failed = e.code === 'NOTFOUND' ? 127 : 126;
            if (pipeW) pipeW.close();
            if (pipeR) { pipeR.close(); pipeR = null; }
        } finally {
            toClose.forEach(f => f.close());
            if (prevR) { prevR.close(); prevR = null; }
        }
        prevR = pipeR;
    }

    let code = 0;
    for (const pid of pids) code = await k.waitpid(pid);
    return failed || code;
}

async function executeLine(line) {
    const cmds = parseLine(line);
    if (!cmds.length) return;
    if (cmds.length === 1) {
        const [cmd, ...rest] = cmds[0].argv;
        if (cmd === 'cd') {
            const target = rest[0] ?? shellState.env.HOME;
            try {
                const abs = k.vfs.normalize(shellState.cwd, target);
                const st = k.vfs.stat(abs);
                if (st.type !== 'dir') { term.writeln('cd: ' + target + ': Not a directory'); return; }
                shellState.cwd = abs;
            } catch (e) { term.writeln('cd: ' + e.message); }
            return;
        }
        if (cmd === 'clear') { term.clear(); return; }
        if (cmd === 'help') { term.writeln('commands: echo ls cat pwd uname whoami cd clear help'); term.writeln('try: ls /bin | cat    echo "Hello World"     cat /etc/motd'); return; }

        if (cmds === 'export') {
            for (const arg of rest) {
                const eq = arg.indexOf('=');
                if (eq > 0) shellState.env[arg.slice(0, eq)] = arg.slice(eq + 1);
            }
            return;
        }
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(cmd)) {
            const eq = cmd.indexOf('=');
            shellState.env[cmd.slice(0, eq)] = cmd.slice(eq + 1);
            return;
        }
    }
    shellState.lastStatus = await runPipeline(cmds);
}

const history = []; let histPos = -1;
function readLine(prompt) {
    return new Promise(resolve => {
        let buf = '';
        term.write(prompt);
        const disp = term.onData(data => {
            for (let i = 0; i < data.length;) {
                if (data.startsWith('\x1b[A', i)) { i += 3;
                    if (history.length) { if (histPos === -1) histPos = history.length - 1; else if (histPos > 0) histPos--; buf = history[histPos]; term.write('\r\x1b[K' + prompt + buf); }
                    continue;
                }
                if (data.startsWith('\x1b[B', i)) { i += 3; 
                    if (histPos !== -1) { histPos++; if (histPos >= history.length) { histPos = -1; buf = ''; } else { buf = history[histPos]; } term.write('\r\x1b[K' + prompt + buf); }
                    continue;
                }
                if (data.startsWith('\x1b[C', i) || data.startsWith('\x1b[D', i)) { i += 3; continue; }
                const ch = data[i++];
                if (ch === '\r') { term.write('\r\n'); disp.dispose(); if (buf.trim()) history.push(buf); histPos = -1; resolve(buf); return; }
                else if (ch === '\x7f' || ch === '\b') { if (buf) { buf = buf.slice(0, -1); term.write('\b \b'); } }
                else if (ch === '\x03') { term.write('^C\r\n'); disp.dispose(); histPos = -1; resolve(''); return; }
                else if (ch === '\x04') { if (!buf) { disp.dispose(); resolve(null); return; } }
                else if (ch === '\x0c') { term.clear(); term.write(prompt + buf); }
                else if (ch >= ' ') { buf += ch; term.write(ch); }
            }
        });
    });
}

term.writeln('BreiscotOS Core 0.1.0 (bsh)');
term.writeln('Write help, try: ls /bin | cat');

if (window.lucide) window.lucide.createIcons();

while (true) {
    const line = await readLine('root@breiscot:' + shellState.cwd + '# ');
    if (line === null) { term.writeln('logout'); break; }
    if (!line.trim() || line.trim().startsWith('#')) continue;
    try { await executeLine(line); } catch (e) { term.writeln('bsh: ' + e.message); }
}