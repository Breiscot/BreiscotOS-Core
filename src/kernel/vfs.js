import { KernelError } from './errno.js';

export class VFS {
    constructor() {
        this.root = this._newDir(0o755);
    }

    _newDir(mode) {
        return {type: 'dir', children: new Map(), mode, uid: 0, gid: 0, mtime: Date.now() };
    }

    normalize(cwd, path) {
        const full = path.startsWith('/') ? path : cwd + '/' + path;
        const out = [];
        for (const part of full.split('/')) {
            if (part === '' || part === '.') continue;
            if (part === '..') out.pop();
            else out.push(part);
        }
        return '/' + out.join('/');
    }

    resolve(path) {
        let node = this.root;
        for (const part of this.normalize('/', path).split('/').filter(Boolean)) {
            if (node.type !== 'dir') throw new KernelError('ENOTDIR', path);
            const next = node.children.get(part);
            if (!next) throw new KernelError ('ENOENT', path);
            node = next;
        }
        return node;
    }

    _parent(path) {
        const abs = this.normalize('/', path);
        if (abs === '/') throw new KernelError('EINVAL', 'root');
        const i = abs.lastIndexOf('/');
        const parentPath = abs.slice(0, i) || '/';
        const parent = this.resolve(parentPath);
        if (parent.type !== 'dir') throw new KernelError('ENOTDIR', parentPath);
        return [parent, abs.slice(i + 1), abs];
    }

    mkdir(path, mode = 0o755) {
        const [parent, name, abs] = this._parent(path);
        if (parent.children.has(name)) throw new KernelError('EEXIST', abs);
        parent.children.set(name, this._newDir(mode));
    }

    mkdirp(path) {
        let current = '';
        for (const part of this.normalize('/', path).split('/').filter(Boolean)) {
            current += '/' + part;
            try { this.mkdir(current); }
            catch (e) { if (e.code !== 'EEXIST') throw e; }
        }
    }

    writeFile(path, content, mode = 0o644) {
        const [parent, name, abs] = this._parent(path);
        if (parent.children.get(name)?.type === 'dir') throw new KernelError('EISDIR', abs);
        const data = typeof content === 'string' ? new TextEncoder().encode(content) : content;
        parent.children.set(name, { type: 'file', data, mode, uid: 0, gid: 0, mtime: Date.now() });
    }

    readFile(path) {
        const node = this.resolve(path);
        if (node.type === 'dir') throw new KernelError('EISDIR', path);
        return node.data;
    }

    readdir(path) {
        const node = this.resolve(path);
        if (node.type !== 'dir') throw new KernelError('ENOTDIR', path);
        return [...node.children.keys()].sort();
    }

    stat(path) {
        const n = this.resolve(path);
        return {
            type: n.type, mode: n.mode, uid: n.uid, gid: n.gid, mtime: n.mtime,
            size: n.type === 'file' ? n.data.length : n.children.size,
        };
    }
}