// For the moment this is a "fake terminal", I will change it
import { Kernel } from './kernel/kernel.js';
import { FileDesc, createPipe, createNullFile } from './kernel/file.js';
import { installBin } from './userland/bin.js';

const screenEl = document.getElementById('screen');

// It writes the messages of the boot directly on the screen
function say(text) {
    screenEl.textContent += text;
    screenEl.scrollTop = screenEl.scrollHeight;
}

function createScreen() {
    const decoder = new TextDecoder();
    return new FileDesc({
        async read() { return new Uint8Array(0); },
        async write(data) { say(decoder.decode(data, { stream: true })); return data.length; },
        close() {},
    });
}

const screen = createScreen();
const stdin = createNullFile();

// Boot
say ('=== BreiscotOS Core ===\n');
const k = new Kernel();
say('[kernel] file system created\n');

installBin(k.vfs);
k.vfs.mkdirp('/etc');
k.vfs.writeFile('/etc/motd', 'Welcome in BreiscotOS Core\n');
say('[kernel] /bin installed\n\n');

async function run(argv) {
    say('$ ' + argv.join(' ') + '\n');
    try {
        const p = k.spawn('/bin/' + argv[0], argv, undefined, { 0: stdin, 1: screen, 2: screen });
        const code = await k.waitpid(p.pid);
        if (code !== 0) say('(exit code ' + code + ')\n');
    } catch (e) {
        say(argv[0] + ': ' + e.message + '\n');
    }
    say('\n');
}

async function pipeline(argvA, argvB) {
    say('$ ' + argvA.join(' ') + ' | ' + argvB.join(' ') + '\n');
    const [r, w] = createPipe();

    const a = k.spawn('/bin/' + argvA[0], argvA, undefined, { 0: stdin, 1: w, 2: screen });
    const b = k.spawn('/bin/' + argvB[0], argvB, undefined, { 0: r, 1: screen, 2: screen });

    w.close();
    r.close();

    await k.waitpid(a.pid);
    await k.waitpid(b.pid);
    say('\n');
}

// TEST
await run(['echo', 'Hello', 'by', 'BreiscotOS Core']);
await run(['ls', '/bin']);
await pipeline(['ls', '/bin'], ['cat']);
await run(['cat', '/etc/motd']);
await run(['cat', '/file/that/not/exist'])  // I'm testing that

say('[kernel] processes that remain in tabel: ' + k.procs.size + '\n');

window.k = k;