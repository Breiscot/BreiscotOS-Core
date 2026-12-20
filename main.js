import { Terminal } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import 'xterm/css/xterm.css';
import { createKernel, checkSupport } from "unkernel";
import { createWindow, isOpen } from "./windows.js";

// Terminal with xterm.js
const termWin = createWindow({
    id: 'terminal',
    title: 'root - Alpine Linux',
    width: 820,
    height: 500,
    keepAlive: true,
});
termWin.body.style.background = '#0a0a0c';
const container = termWin.body;

const term = new Terminal({
    cursorBlink: true,
    fontSize: 14,
    fontFamily: 'Menlo, Consolas, monospace',
    theme: {
        background: '#0a0a0c',
        foreground: '#e4e4e7',
        cursor: '#4ade80',
        selectionBackground: 'rgba(74,255,128,0.3)',
    },
});

const fit = new FitAddon();
term.loadAddon(fit);
term.open(container);
container.addEventListener('click', () => term.focus());
fit.fit();
term.focus();

new ResizeObserver(() => fit.fit()).observe(container);

if (window.lucide) window.lucide.createIcons();

const support = await checkSupport();
if (!support.ok) {
    term.writeln('This browser not support breiscotos-linux:');
    for (const p of support.problems) term.writeln(' - ' + p);
    throw new Error('browser not supported');
}

// Boot Section of Linux
term.writeln('BreiscotOS Core: booting of the kernel Linux...');

const vm = await createKernel({
    distro: '/distros/alpine.erofs',
    onProgress: (p) => console.log('boot:', p.stage),
});

// Output
vm.onOutput((bytes) => term.write(bytes));

// Keyboard
term.onData((data) => vm.write(data));

// Resize of terminal
term.onResize(({ cols, rows }) => vm.resize(cols, rows));
vm.resize(term.cols, term.rows);

vm.exited.then(({ code, kind }) => {
    term.writeln('\r\n[shut down system: ' + kind + ', code ' + code + ']');
});

window.vm = vm;
window.term = term;

// Dock
const dockApps = {
    terminal: () => { termWin.show(); term.focus(); },
};

document.querySelectorAll('#dock .app').forEach((el) => {
    el.addEventListener('click', () => dockApps[el.dataset.app]?.());
});

function refreshDock() {
    document.querySelectorAll('#dock .app').forEach((el) => {
        el.classList.toggle('active', isOpen(el.dataset.app));
    });
}
document.addEventListener('wm-change', refreshDock);
refreshDock();

await vm.exec('sh', ['-c', `
    hostname breiscotos-linux
    echo breiscotos-linux > /etc/hostname
    echo "Welcome in BreiscotOS Core" > /etc/motd
    `], { user: 'root'});