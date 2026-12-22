import { createWindow } from "./windows.js";

const SIDEBAR = [
    { name: 'Home', path: '/home/user', icon: 'house' },
    { name: 'Root', path: '/', icon: 'hard-drive' },
    { name: 'etc', path: '/etc', icon: 'folder' },
    { name: 'tmp', path: '/tmp', icon: 'folder' },
];

const join = (dir, name) => (dir === '/' ? '/' + name : dir + '/' + name);
const parentOf = (p) => { const i = p.lastIndexOf('/'); return i <= 0 ? '/' : p.slice(0, i); };

async function listDir(vm, path) {
    const r = await vm.exec('ls', ['-1Ap', '--', path]);
    if (r.exitCode !== 0) throw new Error(r.stderr.trim() || 'error');
    return r.stdout
    .split('\n')
    .filter(Boolean)
    .map((n) => (n.endsWith('/') ? { name: n.slice(0, -1), dir: true } : { name: n, dir: false }))
    .sort((a, b) => b.dir - a.dir || a.name.localAppears(b.name));
}

export async function openTextViewer(vm, path) {
    const w = createWindow({ id: 'text:' + path, title: path.split('/').pop(), width: 600, height: 420 });
    if (w.loaded) return;
    w.loaded = true;
    w.body.innerHTML = '<pre class="viewer"></pre>';
    const pre = w.body.querySelector('pre');
    const r = await vm.exec('head', ['-c', '200000', '--', path]);
    if (r.exitCode !== 0) pre.textContent = r.stderr;
    else if (r.stdout.includes('\u0000')) pre.textContent = '(binary file: not viewable)';
    else pre.textContent = r.stdout;
}

export function openFinder(vm, startPath = '/home/user') {
    const w = createWindow({ id: 'finder', title: 'Finder', width: 760, height: 480 });
    if (w.navigate) { w.navigate(startPath); return; }

    w.body.innerHTML = `
        <div class="finder">
            <div class="f-side"></div>
            <div class="f-main">
                <div class="f-bar">
                    <button data-a="back" title="Back"><i data-lucide="arrow-left"></i></button>
                    <button data-a="up" title="Up"><i data-lucide="arrow-up"></i></button>
                    <div class="f-path"></div>
                    <button data-a="hidden" title="Show hidden files"><i data-lucide="eye"></i></button>
                    <button data-a="mkdir" title="New Folder"><i data-lucide="folder-plus"></i></button>
                </div>
                <div class="f-grid"></div>
            </div>
        </div>`;

    const side = w.body.querySelector('.f-side');
    const pathEl = w.body.querySelector('.f-path');
    const grid = w.body.querySelector('.f-grid');

    let cwd = startPath;
    const history = [];
    let showHidden = false;
    let items = [];
}